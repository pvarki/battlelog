import { Fragment } from "react";
import type { Forecast } from "../../../../server/src/services/drone-weather/model.ts";
import { type MessageKey, t } from "../../i18n/index.ts";
import { forecastColumns, rows } from "./forecast-table.ts";

const COLOR_NAME = {
  red: "weather.red",
  yellow: "weather.yellow",
  green: "weather.green",
} as const satisfies Record<string, MessageKey>;

export function ForecastTable({ forecast, location }: { forecast: Forecast; location: string }) {
  const columns = forecastColumns(forecast);
  return (
    <section
      className="drone-weather-scroll"
      aria-label={t("weather.scroll")}
      // biome-ignore lint/a11y/noNoninteractiveTabindex: Keyboard users need to scroll this table on both axes.
      tabIndex={0}
    >
      <table className="drone-weather-table" aria-label={t("weather.tableLabel", { location })}>
        <thead>
          <tr>
            <th scope="col">UTC</th>
            {columns.map(({ time, severity }) => (
              <th
                scope="col"
                key={time}
                data-hour-color={severity}
                title={t("weather.hourTitle", {
                  time: `${time.slice(0, 10)} ${time.slice(11, 16)}`,
                  severity: t(COLOR_NAME[severity]),
                })}
              >
                <time dateTime={time}>{time.slice(11, 13)}</time>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((metric, i) => (
            <Fragment key={metric.key}>
              {metric.section && (
                <tr className="drone-weather-level">
                  <th colSpan={columns.length + 1}>
                    <span>{metric.section.replace("m", " m")}</span>
                  </th>
                </tr>
              )}
              <tr data-metric={metric.key}>
                <th
                  scope="row"
                  className="drone-weather-label"
                  aria-label={
                    metric.level === "surface"
                      ? metric.label
                      : t("weather.atLevel", { label: metric.label, level: metric.level })
                  }
                >
                  <span className="drone-weather-long">{metric.label}</span>
                  <span className="drone-weather-short">
                    {metric.short}
                    <br />
                    <small>{metric.unit ? `(${metric.unit})` : "\u00a0"}</small>
                  </span>
                </th>
                {columns.map(({ time, cells }) => {
                  const cell = cells[i];
                  return (
                    <td
                      key={time}
                      data-fmi-color={cell?.color}
                      title={cell?.color ? `FMI ${t(COLOR_NAME[cell.color])}` : undefined}
                      aria-label={cell?.text ? undefined : t("weather.noValue")}
                    >
                      {cell?.text}
                    </td>
                  );
                })}
              </tr>
            </Fragment>
          ))}
        </tbody>
      </table>
    </section>
  );
}
