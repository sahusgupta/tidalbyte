const get = (id) => document.getElementById(id);
const notes = document.querySelector("dialog");
get("notes-button").addEventListener("click", () => notes.showModal());

// Keep the full simulator reachable when this directory is copied to another site.
const simulatorUrl = new URL(get("full").href);

async function mount() {
  const [response, { createScene }] = await Promise.all([
    fetch(new URL("./scene.json", import.meta.url)), import("./scene.js"),
  ]);
  if (!response.ok) throw new Error("Could not load the Houston study");
  const data = await response.json();
  const { frames } = data;
  if (!frames?.length) throw new Error("Missing storm snapshots");
  const canvas = document.querySelector("canvas");
  const scene = createScene(canvas, data);
  const slider = get("stage");
  const play = get("play");
  const last = frames.length - 1;
  let stage = 0;
  let timer;
  const stop = () => {
    clearInterval(timer);
    timer = undefined;
    play.dataset.playing = "false";
    get("play-label").textContent = stage === last ? "Replay storm" : "Play storm";
  };
  const setStage = (index) => {
    stage = Math.max(0, Math.min(last, index));
    const frame = frames[stage];
    scene.setFrame(stage);
    slider.value = String(stage);
    slider.setAttribute("aria-valuetext", frame.label);
    get("stage-label").textContent = frame.label;
    const distance = frame.routeDistanceM;
    const routeText = { clear: "Direct route open", detour: "Ambulance detour", blocked: "Route cut off" };
    get("condition").textContent = frame.routeStatus === "clear" && frame.closedRoads > 0
      ? `${frame.closedRoads} road segments closed` : routeText[frame.routeStatus];
    const added = distance - frames[0].routeDistanceM;
    const change = added >= 50 ? ` · +${(added / 1000).toFixed(2)} km` : "";
    get("distance").textContent = distance == null ? "No reachable route in this scenario."
      : `${(distance / 1000).toFixed(2)} km to the ER${change}`;
    if (stage === last || timer === undefined) stop();
  };
  slider.max = String(last);
  get("place").textContent = data.place || "Texas Medical Center";
  simulatorUrl.hash = "/zone/" + encodeURIComponent(data.regionId);
  get("full").href = simulatorUrl.href;
  if (window.self === window.top) get("full").target = "_self";
  setStage(0);
  for (const id of ["play", "stage", "left", "right"]) get(id).disabled = false;
  slider.addEventListener("input", () => { stop(); setStage(Number(slider.value)); });
  play.addEventListener("click", () => {
    if (timer !== undefined) { stop(); return; }
    if (stage === last) setStage(0);
    // Each stop is an actual model output. Only the visitor starts playback.
    timer = setInterval(() => setStage(stage + 1), 2300);
    play.dataset.playing = "true";
    get("play-label").textContent = "Pause storm";
  });
  get("left").addEventListener("click", () => scene.orbit(-18));
  get("right").addEventListener("click", () => scene.orbit(18));
  let drag;
  canvas.addEventListener("pointerdown", (event) => {
    if (!event.isPrimary || event.button !== 0) return;
    drag = { id: event.pointerId, x: event.clientX };
    canvas.setPointerCapture(event.pointerId);
  });
  canvas.addEventListener("pointermove", (event) => {
    if (drag?.id !== event.pointerId) return;
    scene.orbit((event.clientX - drag.x) * .33);
    drag.x = event.clientX;
  });
  canvas.addEventListener("lostpointercapture", () => { drag = undefined; });
  document.addEventListener("visibilitychange", () => { if (document.hidden) stop(); });
  const visibility = new IntersectionObserver(([entry]) => { if (!entry.isIntersecting) stop(); });
  visibility.observe(canvas);
  window.addEventListener("pagehide", (event) => {
    stop();
    if (event.persisted) return;
    visibility.disconnect();
    scene.dispose();
  });
}

mount().catch(() => {
  get("condition").textContent = "The 3D study couldn’t load.";
  get("distance").textContent = "Reload to try again, or open the full simulator.";
});
