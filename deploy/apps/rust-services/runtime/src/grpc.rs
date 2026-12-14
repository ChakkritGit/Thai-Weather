//! gRPC between the native services (proto/internal.proto). A service answers it on GRPC_PORT, beside its HTTP
//! port, only when that is set; health calls it only for the targets given as *_GRPC, so HTTP stays the fallback.
use crate::util;
use axum::Router;
use std::time::Duration;
use tonic::{
    Code, Status,
    metadata::MetadataValue,
    service::Routes,
    transport::{Channel, Endpoint, Server},
};

#[allow(clippy::all, clippy::pedantic)]
pub mod pb {
    include!("pb/internal.rs");
}

type Error = Box<dyn std::error::Error>;

/// GRPC_PORT, or None when the service answers HTTP only.
fn port() -> Result<Option<u16>, Error> {
    match std::env::var("GRPC_PORT") {
        Ok(p) if !p.is_empty() => Ok(Some(p.parse()?)),
        _ => Ok(None),
    }
}

/// Serve `router` on `http` and `routes` on GRPC_PORT (h2c) until SIGTERM; either failing stops both.
pub async fn serve(http: u16, router: Router, routes: Routes) -> Result<(), Error> {
    let Some(grpc) = port()? else {
        return util::serve(http, router).await;
    };
    let listener = tokio::net::TcpListener::bind(("0.0.0.0", http)).await?;
    let (stop, stopped) = tokio::sync::watch::channel(());
    let mut http_stopped = stopped.clone();
    let mut grpc_stopped = stopped;
    tokio::spawn(async move {
        util::terminated().await;
        let _ = stop.send(());
    });
    let http = async move {
        axum::serve(listener, router)
            .with_graceful_shutdown(async move {
                let _ = http_stopped.changed().await;
            })
            .await
            .map_err(Error::from)
    };
    let grpc = async move {
        Server::builder()
            .timeout(Duration::from_secs(30))
            .add_routes(routes)
            .serve_with_shutdown(([0, 0, 0, 0], grpc).into(), async move {
                let _ = grpc_stopped.changed().await;
            })
            .await
            .map_err(Error::from)
    };
    tokio::try_join!(http, grpc)?;
    Ok(())
}

/// A channel to `url` (http://host:port) that connects on first use and reconnects by itself.
pub fn channel(url: &str) -> Result<Channel, Error> {
    Ok(Endpoint::from_shared(url.to_string())?
        .connect_timeout(Duration::from_secs(10))
        .connect_lazy())
}

/// `request` with `secret` in the metadata key `key`; a secret that cannot be a header value is Unavailable,
/// the same "network" failure health reports for it over HTTP.
pub fn with_secret<T>(
    message: T,
    key: &'static str,
    secret: &str,
) -> Result<tonic::Request<T>, Status> {
    let value = MetadataValue::try_from(secret).map_err(|_| Status::unavailable("bad secret"))?;
    let mut request = tonic::Request::new(message);
    request.metadata_mut().insert(key, value);
    Ok(request)
}

/// The secret a caller sent in `key`, empty when missing or not text.
pub fn secret_of<T>(request: &tonic::Request<T>, key: &str) -> String {
    request
        .metadata()
        .get(key)
        .and_then(|v| v.to_str().ok())
        .unwrap_or("")
        .to_string()
}

/// Run `call`, failing with DeadlineExceeded after `timeout`.
pub async fn within<T>(
    timeout: Duration,
    call: impl Future<Output = Result<tonic::Response<T>, Status>>,
) -> Result<T, Status> {
    match tokio::time::timeout(timeout, call).await {
        Ok(r) => r.map(tonic::Response::into_inner),
        Err(_) => Err(Status::deadline_exceeded("timeout")),
    }
}

/// Ask the Probe service on `channel`, with x-status-secret when `secret` is given.
pub async fn status(
    channel: &Channel,
    secret: Option<&str>,
    timeout: Duration,
) -> Result<pb::StatusReply, Status> {
    let request = match secret {
        Some(s) => with_secret(pb::StatusRequest {}, "x-status-secret", s)?,
        None => tonic::Request::new(pb::StatusRequest {}),
    };
    let mut client = pb::probe_client::ProbeClient::new(channel.clone());
    within(timeout, client.status(request)).await
}

/// The HTTP status health has always reported for a failed call, so its answer keeps its shape.
pub fn http_status(code: Code) -> u16 {
    match code {
        Code::InvalidArgument => 400,
        Code::Unauthenticated => 401,
        Code::PermissionDenied => 403,
        Code::NotFound => 404,
        Code::Unimplemented => 501,
        Code::Unavailable => 503,
        Code::DeadlineExceeded => 504,
        _ => 500,
    }
}

/// Fake Probe servers for tests.
#[cfg(test)]
pub(crate) mod testing {
    use super::*;
    use pb::probe_server::{Probe, ProbeServer};

    pub(crate) struct Fixed(pub(crate) Result<pb::StatusReply, Code>);
    #[tonic::async_trait]
    impl Probe for Fixed {
        async fn status(
            &self,
            request: tonic::Request<pb::StatusRequest>,
        ) -> Result<tonic::Response<pb::StatusReply>, Status> {
            if secret_of(&request, "x-status-secret") == "wrong" {
                return Err(Status::permission_denied("forbidden"));
            }
            match &self.0 {
                Ok(r) => Ok(tonic::Response::new(r.clone())),
                Err(c) => Err(Status::new(*c, "fixture")),
            }
        }
    }

    /// A Probe answering `answer` on a free local port, and a channel to it.
    pub(crate) async fn probe(answer: Result<pb::StatusReply, Code>) -> Channel {
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();
        let incoming = tonic::transport::server::TcpIncoming::from(listener);
        tokio::spawn(
            Server::builder()
                .add_service(ProbeServer::new(Fixed(answer)))
                .serve_with_incoming(incoming),
        );
        channel(&format!("http://{addr}")).unwrap()
    }
}

#[cfg(test)]
mod tests {
    use super::testing::probe;
    use super::*;

    #[tokio::test]
    async fn status_round_trip_secret_errors_and_timeouts() {
        let reply = pb::StatusReply {
            service: "push-reminders".into(),
            ok: true,
            protocol: 0,
            last_run: Some("2026-12-14T00:00:00Z".into()),
        };
        let c = probe(Ok(reply.clone())).await;
        let t = Duration::from_secs(5);
        assert_eq!(status(&c, Some("fixture"), t).await.unwrap(), reply);
        assert_eq!(status(&c, None, t).await.unwrap(), reply);
        let denied = status(&c, Some("wrong"), t).await.unwrap_err().code();
        assert_eq!((denied, http_status(denied)), (Code::PermissionDenied, 403));
        assert_eq!(
            status(&c, Some("bad\nsecret"), t).await.unwrap_err().code(),
            Code::Unavailable
        );
        let failing = probe(Err(Code::Internal)).await;
        let internal = status(&failing, None, t).await.unwrap_err().code();
        assert_eq!((internal, http_status(internal)), (Code::Internal, 500));
        // Nothing listens on port 9 of localhost: a refused connection is Unavailable, health's "network".
        let closed = channel("http://127.0.0.1:9").unwrap();
        assert_eq!(
            status(&closed, None, t).await.unwrap_err().code(),
            Code::Unavailable
        );
        let slow = within(Duration::from_millis(50), async {
            tokio::time::sleep(Duration::from_secs(5)).await;
            Ok(tonic::Response::new(()))
        });
        assert_eq!(slow.await.unwrap_err().code(), Code::DeadlineExceeded);
    }
}
