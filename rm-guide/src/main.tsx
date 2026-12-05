import { createRoot } from "react-dom/client";
import BattlelogGuide from "./App";

const root = document.getElementById("root");
if (root) {
  createRoot(root).render(
    <BattlelogGuide data={{ url: "http://localhost:3000" }} meta={{ autoOpenGuides: false }} />,
  );
}
