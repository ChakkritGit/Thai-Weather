use serde::{
    Deserialize, Deserializer, Serialize,
    de::{self, DeserializeSeed, MapAccess, Visitor},
};
use std::{
    collections::{BTreeMap, BTreeSet, HashSet},
    fmt,
    sync::Arc,
};

pub const TIERS: [(&str, i64, usize); 3] = [("1h", 10, 360), ("24h", 60, 1440), ("7d", 600, 1008)];
pub type Values = BTreeMap<String, f64>;
pub type Columns = BTreeMap<String, Vec<Option<f64>>>;
/// Series name -> [sum, samples] for one bucket. About 260 series in each of the 2,808 retained buckets: a String per
/// entry in half-full tree nodes was most of the collector's memory (2026-12-07), so the names are shared (Keys) and a
/// finished bucket's tree is rebuilt full.
pub type Bucket = BTreeMap<Arc<str>, [f64; 2]>;
/// Bucket start -> its series.
pub type Buckets = BTreeMap<i64, Bucket>;
#[derive(Default, Serialize)]
#[serde(transparent)]
pub struct Tiered(pub BTreeMap<String, Buckets>, #[serde(skip)] Keys);

/// One allocation per series name, shared by every bucket of every tier.
#[derive(Default)]
pub struct Keys(HashSet<Arc<str>>);
impl Keys {
    fn get(&mut self, key: &str) -> Arc<str> {
        if let Some(k) = self.0.get(key) {
            return k.clone();
        }
        let k: Arc<str> = key.into();
        self.0.insert(k.clone());
        k
    }
}

/// A saved history is read straight into shared names and full trees: serde's own maps would allocate every name once
/// per entry and insert the entries one at a time.
impl<'de> Deserialize<'de> for Tiered {
    fn deserialize<D: Deserializer<'de>>(d: D) -> Result<Self, D::Error> {
        d.deserialize_map(TiersSeed)
    }
}
struct TiersSeed;
impl<'de> Visitor<'de> for TiersSeed {
    type Value = Tiered;
    fn expecting(&self, f: &mut fmt::Formatter) -> fmt::Result {
        f.write_str("a map of tiers")
    }
    fn visit_map<A: MapAccess<'de>>(self, mut map: A) -> Result<Tiered, A::Error> {
        let mut out = Tiered::default();
        while let Some(name) = map.next_key::<String>()? {
            let buckets = map.next_value_seed(BucketsSeed(&mut out.1))?;
            out.0.insert(name, buckets);
        }
        Ok(out)
    }
}
struct BucketsSeed<'a>(&'a mut Keys);
impl<'de> DeserializeSeed<'de> for BucketsSeed<'_> {
    type Value = Buckets;
    fn deserialize<D: Deserializer<'de>>(self, d: D) -> Result<Buckets, D::Error> {
        d.deserialize_map(self)
    }
}
impl<'de> Visitor<'de> for BucketsSeed<'_> {
    type Value = Buckets;
    fn expecting(&self, f: &mut fmt::Formatter) -> fmt::Result {
        f.write_str("a map of buckets")
    }
    fn visit_map<A: MapAccess<'de>>(self, mut map: A) -> Result<Buckets, A::Error> {
        let keys = self.0;
        let mut out = Buckets::new();
        while let Some(start) = map.next_key::<i64>()? {
            out.insert(start, map.next_value_seed(BucketSeed(&mut *keys))?);
        }
        Ok(out)
    }
}
struct BucketSeed<'a>(&'a mut Keys);
impl<'de> DeserializeSeed<'de> for BucketSeed<'_> {
    type Value = Bucket;
    fn deserialize<D: Deserializer<'de>>(self, d: D) -> Result<Bucket, D::Error> {
        d.deserialize_map(self)
    }
}
impl<'de> Visitor<'de> for BucketSeed<'_> {
    type Value = Bucket;
    fn expecting(&self, f: &mut fmt::Formatter) -> fmt::Result {
        f.write_str("a map of series")
    }
    fn visit_map<A: MapAccess<'de>>(self, mut map: A) -> Result<Bucket, A::Error> {
        let keys = self.0;
        let mut entries = Vec::with_capacity(map.size_hint().unwrap_or(0));
        while let Some(key) = map.next_key_seed(KeySeed(&mut *keys))? {
            entries.push((key, map.next_value::<[f64; 2]>()?));
        }
        Ok(entries.into_iter().collect())
    }
}
struct KeySeed<'a>(&'a mut Keys);
impl<'de> DeserializeSeed<'de> for KeySeed<'_> {
    type Value = Arc<str>;
    fn deserialize<D: Deserializer<'de>>(self, d: D) -> Result<Arc<str>, D::Error> {
        d.deserialize_str(self)
    }
}
impl<'de> Visitor<'de> for KeySeed<'_> {
    type Value = Arc<str>;
    fn expecting(&self, f: &mut fmt::Formatter) -> fmt::Result {
        f.write_str("a series name")
    }
    fn visit_str<E: de::Error>(self, v: &str) -> Result<Arc<str>, E> {
        Ok(self.0.get(v))
    }
}

pub fn tier(name: &str) -> Option<(i64, usize)> {
    TIERS.iter().find(|x| x.0 == name).map(|x| (x.1, x.2))
}
impl Tiered {
    pub fn add(&mut self, ts: f64, values: &Values) {
        self.add_retained(ts, values, ts);
    }
    pub fn add_retained(&mut self, ts: f64, values: &Values, now: f64) {
        for (name, step, count) in TIERS {
            let start = (ts / step as f64).floor() as i64 * step;
            // Log backfill spans seven days, but short tiers must never grow to
            // that whole span before their first normal sampling/prune cycle.
            if (start as f64) < now - step as f64 * count as f64 {
                continue;
            }
            let tier = self.0.entry(name.into()).or_default();
            if !tier.contains_key(&start) {
                // the bucket before this new one is finished: built again from its sorted entries it fills every
                // node, where inserting them one at a time left the nodes about half full
                if let Some((_, done)) = tier.range_mut(..start).next_back() {
                    *done = std::mem::take(done).into_iter().collect();
                }
            }
            let bucket = tier.entry(start).or_default();
            for (key, value) in values {
                if value.is_finite() {
                    let acc = bucket.entry(self.1.get(key)).or_default();
                    acc[0] += value;
                    acc[1] += 1.;
                }
            }
        }
    }
    pub fn prune(&mut self, now: f64) {
        for (name, step, count) in TIERS {
            if let Some(b) = self.0.get_mut(name) {
                b.retain(|t, _| *t as f64 >= now - step as f64 * count as f64);
            }
        }
        // a container replaced by a rollout leaves its names behind once its last bucket is gone
        self.1.0.retain(|k| Arc::strong_count(k) > 1);
    }
    pub fn series(&self, name: &str, now: f64) -> (Vec<i64>, Columns) {
        let (step, count) = tier(name).expect("validated tier");
        let end = (now / step as f64).floor() as i64 * step;
        let times: Vec<_> = (0..count)
            .map(|i| end - step * (count - 1 - i) as i64)
            .collect();
        let empty = BTreeMap::new();
        let buckets = self.0.get(name).unwrap_or(&empty);
        let keys: BTreeSet<_> = buckets.values().flat_map(|b| b.keys()).collect();
        let cols = keys
            .into_iter()
            .map(|key| {
                let counter = key.starts_with("ng:");
                let values = times
                    .iter()
                    .map(|t| match buckets.get(t).and_then(|b| b.get(key)) {
                        Some([sum, n]) => {
                            Some(round(if counter { *sum } else { sum / n }, 10_000.))
                        }
                        None if counter && buckets.contains_key(t) => Some(0.),
                        None => None,
                    })
                    .collect();
                (key.to_string(), values)
            })
            .collect();
        (times, cols)
    }
}
pub fn round(v: f64, scale: f64) -> f64 {
    // Math.round rounds negative ties toward +infinity, unlike f64::round.
    (v * scale + 0.5).floor() / scale
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn counters_sum_gauges_average_and_missing_history_stays_missing() {
        let mut h = Tiered::default();
        h.add(
            20.,
            &Values::from([("cpu_user".into(), 2.), ("ng:all:s2".into(), 1.)]),
        );
        h.add(
            25.,
            &Values::from([("cpu_user".into(), 4.), ("ng:all:s2".into(), 1.)]),
        );
        h.add(30., &Values::from([("cpu_user".into(), 8.)]));
        let (times, cols) = h.series("1h", 30.);
        assert_eq!(times.len(), 360);
        assert_eq!(&times[358..], &[20, 30]);
        assert_eq!(&cols["cpu_user"][358..], &[Some(3.), Some(8.)]);
        assert_eq!(&cols["ng:all:s2"][358..], &[Some(2.), Some(0.)]);
        assert_eq!(cols["ng:all:s2"][357], None);
        let saved = serde_json::to_vec(&h).unwrap();
        let restored: Tiered = serde_json::from_slice(&saved).unwrap();
        assert_eq!(restored.series("1h", 30.), h.series("1h", 30.));
        h.prune(4000.);
        assert!(h.0["1h"].is_empty());
    }
    #[test]
    fn every_bucket_shares_one_copy_of_each_name() {
        let mut h = Tiered::default();
        h.add(20., &Values::from([("c:old:cpu".into(), 1.)]));
        h.add(1200., &Values::from([("cpu_user".into(), 2.)]));
        h.add(1210., &Values::from([("cpu_user".into(), 3.)]));
        let ptrs = |h: &Tiered| {
            h.0.values()
                .flat_map(|b| b.values())
                .flat_map(|b| b.keys())
                .filter(|k| &***k == "cpu_user")
                .map(|k| Arc::as_ptr(k) as *const u8)
                .collect::<BTreeSet<_>>()
        };
        assert_eq!(ptrs(&h).len(), 1);
        let restored: Tiered = serde_json::from_slice(&serde_json::to_vec(&h).unwrap()).unwrap();
        assert_eq!(ptrs(&restored).len(), 1);
        assert_eq!(restored.series("7d", 1210.), h.series("7d", 1210.));
        // the 7d bucket at 1200 outlives the one at 0, which held the only use of the old name
        h.prune(1199. + 7. * 86400.);
        assert!(h.1.0.iter().all(|k| &**k != "c:old:cpu"));
        assert!(h.1.0.iter().any(|k| &**k == "cpu_user"));
    }
    #[test]
    fn backfill_allocates_only_buckets_inside_each_tiers_retention() {
        let mut h = Tiered::default();
        let now = 7. * 86400.;
        let values = Values::from([("ng:all:s2".into(), 1.)]);
        for ts in (0..=now as i64).step_by(10) {
            h.add_retained(ts as f64, &values, now);
        }
        for (name, step, count) in TIERS {
            assert_eq!(h.0[name].len(), count + 1);
            assert_eq!(
                h.0[name].first_key_value().unwrap().0,
                &(now as i64 - step * count as i64)
            );
        }
    }
}
