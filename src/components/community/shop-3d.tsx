"use client";

import { useEffect, useRef } from "react";

/**
 * De 3D-maquette van de winkel (eigen project winkel-3d, zie winkel-3d/CLAUDE.md). De bundel staat kant-en-klaar in
 * public/3d/ (cc-shop3d.js + .css, modellen en texturen in public/3d/models/) en wordt pas geladen als deze sectie op
 * de pagina staat. Opnieuw bouwen: in winkel-3d `npm run build` en dist/, models/ en media/ naar public/3d/ kopiëren.
 *
 * De viewer heeft zijn eigen teksten (Nederlands, uit winkel-3d/content/nl/ui.json); de kop erboven komt van de pagina.
 */
type Shop3dApi = { destroy?: () => void };
type Shop3dGlobal = { mount: (el: HTMLElement) => Shop3dApi };

const BASE = "/3d/";
let loading: Promise<Shop3dGlobal> | null = null;

function loadBundle(): Promise<Shop3dGlobal> {
  const w = window as unknown as { ccShop3d?: Shop3dGlobal };
  if (w.ccShop3d) return Promise.resolve(w.ccShop3d);
  if (loading) return loading;
  loading = new Promise((resolve, reject) => {
    if (!document.querySelector(`link[data-cc-shop3d-css]`)) {
      const css = document.createElement("link");
      css.rel = "stylesheet";
      css.href = `${BASE}cc-shop3d.css`;
      css.setAttribute("data-cc-shop3d-css", "");
      document.head.appendChild(css);
    }
    const s = document.createElement("script");
    s.src = `${BASE}cc-shop3d.js`;
    s.async = true;
    s.onload = () => (w.ccShop3d ? resolve(w.ccShop3d) : reject(new Error("cc-shop3d niet geladen")));
    s.onerror = () => { loading = null; reject(new Error("cc-shop3d niet geladen")); };
    document.body.appendChild(s);
  });
  return loading;
}

export function Shop3d({ hrefs, start }: { hrefs: Partial<Record<"shop" | "play" | "lounge" | "back" | "facade", string>>; start?: string }) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    let api: Shop3dApi | null = null, gone = false;
    loadBundle()
      .then((g) => { if (!gone) api = g.mount(el); })
      .catch(() => { /* zonder bundel blijft het lege vak staan; de rest van de pagina werkt gewoon */ });
    return () => { gone = true; api?.destroy?.(); };
  }, []);

  return (
    <>
      {/* de kop van de viewer zelf verbergen (de pagina heeft er een) en de koppen in het kaartje in Anton; met !important
          omdat de stylesheet van de viewer buiten de Tailwind-lagen staat */}
      <style>{`.cc-shop3d-embed.cc-s3d{padding:0!important;gap:0!important}.cc-shop3d-embed .cc-s3d__head{display:none!important}.cc-shop3d-embed .cc-s3d__name,.cc-shop3d-embed .cc-s3d__title{font-family:var(--font-anton),"Arial Narrow",sans-serif!important}`}</style>
    <div
      ref={ref}
      data-cc-shop3d=""
      data-models-base={`${BASE}models/`}
      data-fallback-src={`${BASE}media/cc-shop3d-fallback.webp`}
      data-href-shop={hrefs.shop}
      data-href-play={hrefs.play}
      data-href-lounge={hrefs.lounge}
      data-href-back={hrefs.back}
      data-href-facade={hrefs.facade}
      data-start={start}
      className="cc-shop3d-embed min-h-[460px]"
    />
    </>
  );
}
