import { Fragment } from "react";
import type { Forecast } from "../../../../server/src/services/drone-weather/model.ts";
import { forecastColumns, rows } from "./forecast-table.ts";

export function ForecastTable({ forecast, location }: { forecast: Forecast; location: string }) {
  const columns = forecastColumns(forecast);
  return (
    <section
      className="drone-weather-scroll"
      aria-label="Scroll forecast by hour and height"
      // biome-ignore lint/a11y/noNoninteractiveTabindex: Keyboard users need to scroll this table on both axes.
      tabIndex={0}
    >
      <table className="drone-weather-table" aria-label={`Hourly forecast for ${location} in UTC`}>
        <thead>
          <tr>
            <th scope="col">UTC</th>
            {columns.map(({ time, severity }) => (
              <th
                scope="col"
                key={time}
                data-hour-color={severity}
                title={`${time.slice(0, 10)} ${time.slice(11, 16)} UTC · FMI ${severity} across all heights`}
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
                    metric.level === "surface" ? metric.label : `${metric.label} at ${metric.level}`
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
                      title={cell?.color ? `FMI ${cell.color}` : undefined}
                      aria-label={cell?.text ? undefined : "No forecast value"}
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
