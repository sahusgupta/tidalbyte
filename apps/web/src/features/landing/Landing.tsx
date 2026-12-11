import { useEffect, useRef, useState } from 'react';
import type { LandingGlobe } from './landingGlobe';
import { RegionInset } from '../earth/RegionInset';
import { HOUSTON_ARCHIVE_LAYERS } from '../earth/archiveLayers';
import { HOUSTON } from '../earth/zones';
import { Icon } from '../../app/Icon';
import '@fontsource-variable/source-sans-3';
import '@fontsource/baskervville/400.css';
import './landing.css';

function HoustonPlate() {
  // The image and outlines share the same WGS84 crop of central Houston.
  const x = (lon: number) => (lon + 95.58) * 640 / 0.44;
  const y = (lat: number) => (29.88 - lat) * 440 / 0.26;
  const { url, bounds: [west, south, east, north] } = HOUSTON_ARCHIVE_LAYERS[0];
  return <svg viewBox="0 0 640 440" className="landing-plate">
    <image href={url} x={x(west)} y={y(north)} width={x(east) - x(west)} height={y(south) - y(north)} preserveAspectRatio="none" />
    {HOUSTON.zones.slice(0, 2).map(zone => {
      const [w, s, e, n] = zone.bbox;
      const right = x(e);
      const middle = (y(n) + y(s)) / 2;
      return <g key={zone.id}>
        <rect x={x(w)} y={y(n)} width={right - x(w)} height={y(s) - y(n)} />
        <line x1={right} y1={middle} x2={right + 22} y2={middle} />
        <text x={right + 29} y={middle} dominantBaseline="central">{zone.name.split(' & ')[0]}</text>
      </g>;
    })}
    <g className="landing-scale">
      {/* At this latitude 5 km spans approximately 75 units of the projected plate. */}
      <path d="M28 400v6h75v-6" />
      <text x="28" y="394">5 km</text>
    </g>
  </svg>;
}

export default function Landing({ chooseArea = false, onCloseChooser }: { chooseArea?: boolean; onCloseChooser?: () => void }) {
  const [preview, setPreview] = useState(HOUSTON.zones[0]);
  const chooser = useRef<HTMLDialogElement>(null);
  const syncScene = useRef<(() => void) | null>(null);
  useEffect(() => {
    if (chooseArea && !chooser.current?.open) chooser.current?.showModal();
    else if (!chooseArea && chooser.current?.open) chooser.current.close();
    syncScene.current?.();
  }, [chooseArea]);
  const scroller = useRef<HTMLDivElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLDivElement>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const root = scroller.current!, visual = stage.current!, mount = canvas.current!;
    let globe: LandingGlobe | undefined;
    let importing = false;
    let disposed = false;
    let unavailable = false;
    let visible = false;
    let progress = 0;

    const fail = () => {
      if (disposed) return;
      unavailable = true;
      setFailed(true);
      // Cesium can report an error during a draw. Release its resources after that draw exits.
      queueMicrotask(() => {
        if (disposed) return;
        globe?.destroy();
        globe = undefined;
        mount.replaceChildren();
      });
    };
    const update = () => {
      progress = Math.min(1, Math.max(0, root.scrollTop / Math.max(1, root.scrollHeight - root.clientHeight)));
      visual.style.setProperty('--earth-opacity', String(Math.min(1, progress * 5)));
      visible = progress > 0 && !chooser.current?.open && !document.hidden;
      if (unavailable) return;
      if (globe) {
        globe.update(progress, visible);
      } else if (visible && !importing) {
        importing = true;
        import('./landingGlobe').then(({ createLandingGlobe }) => {
          importing = false;
          if (disposed || !visible) return;
          globe = createLandingGlobe(mount, progress, fail);
        }).catch(fail);
      }
    };
    syncScene.current = update;
    root.addEventListener('scroll', update, { passive: true });
    document.addEventListener('visibilitychange', update);
    const observer = new ResizeObserver(update); observer.observe(root);
    update();
    return () => {
      disposed = true;
      syncScene.current = null;
      root.removeEventListener('scroll', update);
      document.removeEventListener('visibilitychange', update);
      observer.disconnect();
      globe?.destroy();
    };
  }, []);
  useEffect(() => {
    if (typeof AudioContext === 'undefined') return;
    const journeySound = new AudioContext();
    const unlock = () => {
      if (journeySound.state === 'suspended') void journeySound.resume().catch(() => {});
    };
    const root = scroller.current!;
    let lastPosition = root.scrollTop;
    let lastMove = performance.now();
    let idle: ReturnType<typeof setTimeout>;
    const tone = journeySound.createOscillator();
    tone.type = 'sine';
    tone.frequency.value = 160;
    const gain = journeySound.createGain();
    gain.gain.value = 0;
    tone.connect(gain).connect(journeySound.destination);
    tone.start();
    const fade = () => gain.gain.setTargetAtTime(0, journeySound.currentTime, 0.055);
    const onScroll = () => {
      const position = root.scrollTop;
      const distance = Math.abs(position - lastPosition);
      lastPosition = position;
      if (!distance || document.hidden || chooser.current?.open) return;
      if (journeySound.state !== 'running') return;
      const now = performance.now();
      const speed = Math.min(1, distance / Math.max(8, now - lastMove));
      lastMove = now;
      const progress = Math.max(0, Math.min(1, position / Math.max(1, root.scrollHeight - root.clientHeight)));
      const time = journeySound.currentTime;
      // Absolute scroll depth makes reversals glide back along the same pitch curve.
      tone.frequency.setTargetAtTime(160 + 16 * progress, time, 0.085);
      gain.gain.setTargetAtTime(0.012 + speed * 0.008, time, 0.065);
      clearTimeout(idle);
      idle = setTimeout(fade, 135);
    };
    const gestures = ['pointerdown', 'pointerup', 'click', 'keydown'] as const;
    gestures.forEach(event => root.addEventListener(event, unlock, { capture: true, passive: true }));
    root.addEventListener('scroll', onScroll, { passive: true });
    document.addEventListener('visibilitychange', fade);
    return () => {
      clearTimeout(idle);
      gestures.forEach(event => root.removeEventListener(event, unlock, true));
      root.removeEventListener('scroll', onScroll);
      document.removeEventListener('visibilitychange', fade);
      tone.stop();
      gain.disconnect();
      void journeySound.close();
    };
  }, []);
  const beginJourney = () => {
    const root = scroller.current;
    const nextChapter = root?.querySelector<HTMLElement>('.landing-orbit');
    if (!root || !nextChapter) return;
    root.scrollTo({
      top: nextChapter.offsetTop,
      behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
    });
  };
  return <div className="landing" ref={scroller}>
    <a className="landing-skip" href="#/simulate">Skip to Houston area selection</a>
    <header className="landing-header">
      <a href="#/" className="landing-brand" aria-label="Flüd home"><Icon name="globe" size={25} />Flüd</a>
    </header>
    <div className="landing-visual" ref={stage} aria-hidden="true">
      <div className="landing-earth" ref={canvas} />
      {failed && <div className="landing-fallback" />}
      <div className="landing-shade" />
    </div>
    <main className="landing-story">
      <section className="landing-chapter landing-intro">
        <div className="landing-map" aria-hidden="true"><HoustonPlate /></div>
        <div className="landing-copy">
          <h1>When Houston<br />floods.</h1>
          <p>Model a storm in five neighborhoods and see how flooded streets change the route to a hospital.</p>
          <div className="landing-actions">
            <a className="landing-primary" href="#/simulate">Open simulator <Icon name="arrow" size={17} /></a>
            <a className="landing-demo-link" href="/demo/index.html"><Icon name="play" size={16} /> Try the 3D demo</a>
          </div>
        </div>
        <button type="button" className="landing-scroll" onClick={beginJourney}>Explore the globe <Icon name="down" size={16} /></button>
      </section>
      <section id="landing-earth" className="landing-chapter landing-orbit"><div className="landing-copy"><h2>The Gulf Coast.</h2><p>Follow the coast of Texas to the bayous that run through Houston.</p><button className="landing-text-link" onClick={() => scroller.current?.scrollTo({ top: scroller.current.scrollHeight, behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' })}>Zoom into Houston <Icon name="down" size={15} /></button></div></section>
      <section className="landing-chapter landing-houston"><div className="landing-copy"><h2>Down to<br />street level.</h2><p>Choose a neighborhood, set the rainfall and test how agencies can keep routes open.</p><a className="landing-primary" href="#/simulate">Choose an area <Icon name="arrow" size={18} /></a><small>For planning exercises. Use local emergency alerts during a flood.</small></div></section>
    </main>
    <dialog className="area-chooser" ref={chooser} aria-labelledby="area-title" onCancel={onCloseChooser}>
      <div className="area-heading"><h2 id="area-title">Where in Houston?</h2><button type="button" onClick={onCloseChooser} aria-label="Close area selection">Close</button></div>
      <div className="area-spread">
        <div className="area-preview">
          <RegionInset region={HOUSTON} highlighted={preview.id} />
          <div className="area-caption"><strong>{preview.name}</strong><p>{preview.summary}</p></div>
        </div>
        <nav aria-label="Houston simulation areas">
          {HOUSTON.zones.map((area, index) => <a key={area.id} href={`#/zone/${area.id}`}
            data-preview={preview.id === area.id} onFocus={() => setPreview(area)} onMouseEnter={() => setPreview(area)}>
            <span className="area-key" aria-hidden="true">{String.fromCharCode(65 + index)}</span>
            <span><strong>{area.name}</strong><small>{area.area}</small></span><Icon name="arrow" size={16} />
          </a>)}
        </nav>
      </div>
    </dialog>
    <footer className="landing-footer"><span>Houston, Texas</span><span>Imagery · USDA / USGS, Esri &amp; contributors</span></footer>
  </div>;
}
