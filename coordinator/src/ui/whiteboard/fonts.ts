declare global {
  interface Window {
    EXCALIDRAW_ASSET_PATH?: string;
  }
}
// Excalidraw reads this while it loads, so it has to be there first
window.EXCALIDRAW_ASSET_PATH = document.body.dataset.base;

export {};
