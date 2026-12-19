import { ActionIcon, Menu } from "@mantine/core";
import { notifications } from "@mantine/notifications";
import { IconCamera, IconPhoto, IconPrinter } from "@tabler/icons-react";
import type { Map as MapLibreMap } from "maplibre-gl";
import { t } from "../../i18n/index.ts";
import type { CoordFormat } from "../coords.ts";
import { download } from "../download.ts";
import { mapImageBlob, printImage } from "./map-image.ts";

const fileStamp = () => new Date().toISOString().slice(0, 16).replace(/[-:T]/g, "");

const imageFailed = (err: unknown) =>
  notifications.show({
    color: "danger",
    title: t("tak.map.couldnTMakeTheMap"),
    message: err instanceof Error ? err.message : String(err),
  });

/** The map on screen as a picture: saved as a file or printed. */
export const MapImageButton = ({
  map,
  coordFormat,
}: {
  map: MapLibreMap;
  coordFormat: CoordFormat;
}) => (
  <Menu position="left-start" withinPortal>
    <Menu.Target>
      <ActionIcon
        variant="default"
        size="md"
        aria-label={t("tak.map.mapImage")}
        title={t("tak.map.saveOrPrintTheMap")}
      >
        <IconCamera size={18} />
      </ActionIcon>
    </Menu.Target>
    <Menu.Dropdown>
      <Menu.Item
        leftSection={<IconPhoto size={14} />}
        onClick={() =>
          void mapImageBlob(map, coordFormat).then(
            (blob) => download(blob, `battlelog-map-${fileStamp()}.png`),
            imageFailed,
          )
        }
      >
        {t("tak.map.saveAsImage")}
      </Menu.Item>
      <Menu.Item
        leftSection={<IconPrinter size={14} />}
        onClick={() => void mapImageBlob(map, coordFormat).then(printImage, imageFailed)}
      >
        {t("widget.print")}
      </Menu.Item>
    </Menu.Dropdown>
  </Menu>
);
