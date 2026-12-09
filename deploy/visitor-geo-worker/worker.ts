/**
 * chakkritton.com/api/weather: the portfolio header's weather for where the reader is (WebProfile,
 * src/app/api/weather/route.ts, which reads Thai Weather's /forecast for it).
 *
 * On that path alone, in front of the portfolio, this passes the request on with Cloudflare's guess of where the
 * reader's connection comes from (`request.cf`, about a city) as `x-geo-lat` / `x-geo-lon`; copies the reader sent
 * are dropped first. It keeps nothing, and no other path or site gets the headers (a zone-wide "visitor location
 * headers" transform would have given them to every app behind the zone).
 */
type Place = { latitude?: string; longitude?: string }

export default {
  async fetch(request: Request): Promise<Response> {
    const place = (request as Request & { cf?: Place }).cf
    const headers = new Headers(request.headers)
    headers.delete('x-geo-lat')
    headers.delete('x-geo-lon')
    if (place?.latitude && place.longitude) {
      headers.set('x-geo-lat', place.latitude)
      headers.set('x-geo-lon', place.longitude)
    }
    // a Worker's request to its own route goes on to the origin, not back into the Worker
    return fetch(new Request(request, { headers }))
  },
}
