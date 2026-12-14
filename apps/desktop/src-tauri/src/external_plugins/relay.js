const appOrigin = location.ancestorOrigins[0];
const guest = document.querySelector("iframe");

if (
  appOrigin === "http://tauri.localhost" ||
  appOrigin === "http://localhost:1420"
) {
  window.addEventListener("message", (event) => {
    // oxlint-disable-next-line anti-slop/no-runtime-typeof -- Only serialized messages may cross the frame boundary.
    if (typeof event.data !== "string") return;
    if (event.source === window.parent && event.origin === appOrigin) {
      // The guest sandbox gives it an opaque origin.
      guest.contentWindow.postMessage(event.data, "*");
    } else if (
      event.source === guest.contentWindow &&
      event.origin === "null"
    ) {
      window.parent.postMessage(event.data, appOrigin);
    }
  });
  guest.src = location.pathname.replace("/host/", "/frame/");
}
