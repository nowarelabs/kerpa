import { AtlasApp } from "./ui/atlas.ts";

if (customElements.get("atlas-app") === undefined) {
  customElements.define("atlas-app", AtlasApp);
}
