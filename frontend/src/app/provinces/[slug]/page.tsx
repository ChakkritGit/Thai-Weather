import type { Metadata } from "next";
import { notFound } from "next/navigation";
import type { Meta, ProvinceDetail, ProvinceWithDays } from "@/lib/api";
import { hourPicture } from "@/lib/condition";
import { forecastSentence } from "@/lib/forecastText";
import { fmtDateTime } from "@/lib/format";
import { findProvince, paths, provinceSlug } from "@/lib/paths";
import { pageMeta, thaiPlace } from "@/lib/seo";
import { fromApi, getPrefs, siteUrl } from "@/lib/server";
import { parseStamp, stampStep } from "@/lib/shareTime";
import { JsonLd } from "@/components/JsonLd";
import { Warming } from "@/components/Shell";
import { ProvinceView } from "@/views/ProvinceView";

type Params = {
  params: Promise<{ slug: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

async function load(slug: string) {
  const list = await fromApi<{ provinces: ProvinceWithDays[] }>(
    "/api/v1/provinces",
    300,
  );
  if (!list) return { status: "down" as const };
  const p = findProvince(list.provinces, slug);
  if (!p) return { status: "missing" as const };
  return { status: "ok" as const, province: p };
}

export async function generateMetadata({ params, searchParams }: Params): Promise<Metadata> {
  const { slug } = await params;
  const stamp = parseStamp((await searchParams).t);
  const res = await load(slug);
  if (res.status !== "ok") return { title: "พยากรณ์อากาศรายจังหวัด" };
  const p = res.province;
  const { lang } = await getPrefs();
  const day = p.days.find((d) => d.hours >= 12) ?? p.days[0];
  const title =
    lang === "th"
      ? `พยากรณ์อากาศ${p.name_th} ความละเอียด 2 กม.`
      : `${p.name_en} weather forecast (2 km)`;
  const description = day ? forecastSentence(day, lang) : undefined;
  const image = `/og/province/${provinceSlug(p)}`;
  const page = { description, path: paths.province(p) };
  const d = stamp ? await fromApi<ProvinceDetail>(`/api/v1/provinces/${p.id}`, 300) : null;
  if (!stamp || !d) return pageMeta({ ...page, title, image });
  // a shared hour (lib/shareTime.ts): its own title and card. og:url is left out, as Next would drop the ?t= and
  // Facebook would then show the plain page's card; search engines still get the plain page as canonical
  const i = stampStep(d.times, stamp);
  const sky = hourPicture(d.hourly, d.times, i);
  const meta = pageMeta({
    ...page,
    title: `${lang === "th" ? p.name_th : p.name_en} ${Math.round(d.hourly.temp[i])}° ${lang === "th" ? sky.th : sky.en} · ${fmtDateTime(d.times[i], lang)}`,
    image: `${image}?t=${stamp}`,
  });
  return { ...meta, openGraph: { ...meta.openGraph, url: undefined } };
}

export default async function ProvinceRoute({ params }: Pick<Params, "params">) {
  const { slug } = await params;
  const res = await load(slug);
  if (res.status === "missing") notFound();
  if (res.status === "down") return <Warming reachable={false} />;
  const [data, meta] = await Promise.all([
    fromApi<ProvinceDetail>(`/api/v1/provinces/${res.province.id}`, 300),
    fromApi<Meta>("/api/v1/meta", 300),
  ]);
  if (!data) return <Warming reachable={false} />;
  const { lang } = await getPrefs();
  const region = meta?.regions.find((r) => r.id === data.region);
  const base = siteUrl();
  const crumbs = {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: [
      {
        "@type": "ListItem",
        position: 1,
        name: "ฟ้าละเอียด",
        item: `${base}/`,
      },
      {
        "@type": "ListItem",
        position: 2,
        name: "รายจังหวัด",
        item: `${base}${paths.provinces}`,
      },
      {
        "@type": "ListItem",
        position: 3,
        name: thaiPlace(data.name_th),
        item: `${base}${paths.province(data)}`,
      },
    ],
  };
  return (
    <>
      <JsonLd data={crumbs} />
      <ProvinceView
        data={data}
        regionName={
          region ? (lang === "th" ? region.name_th : region.name_en) : ""
        }
        fineKm={
          meta?.run?.fine_grid.resolution_km ?? meta?.fine_grid.resolution_km
        }
        coarseKm={meta?.run?.coarse_grid.resolution_km}
      />
    </>
  );
}
