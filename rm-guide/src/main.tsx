import i18n from "i18next";
import { createRoot } from "react-dom/client";
import { initReactI18next } from "react-i18next";
import BattlelogGuide from "./App";

void i18n.use(initReactI18next).init({
  lng: "en",
  fallbackLng: "en",
  resources: { en: { translation: {} } },
});

const root = document.getElementById("root");
if (root) {
  createRoot(root).render(
    <BattlelogGuide data={{ url: "http://localhost:3000" }} meta={{ autoOpenGuides: false }} />,
  );
}
