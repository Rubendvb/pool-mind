interface Props {
  /** Path in the private bucket */
  path: string;
  /** Signed links of the whole page (one request for all photos) */
  urls: Promise<Record<string, string>>;
  date: string;
}

/** Link + thumbnail of a measurement photo. Server Component: use inside <Suspense> */
export async function MeasurementPhoto({ path, urls, date }: Props) {
  const url = (await urls)[path];
  if (!url) return null;
  return (
    <a
      href={url}
      target="_blank"
      rel="noopener noreferrer"
      className="glass p-2 flex items-center gap-3 rounded-xl hover:bg-white/5 transition-colors"
    >
      {/* eslint-disable-next-line @next/next/no-img-element -- short-lived signed URL from private storage */}
      <img
        src={url}
        alt={`Foto da medição de ${date}`}
        loading="lazy"
        className="w-14 h-14 object-cover rounded-lg"
      />
      <span className="text-xs text-ocean-300">📷 Ver foto da medição</span>
    </a>
  );
}
