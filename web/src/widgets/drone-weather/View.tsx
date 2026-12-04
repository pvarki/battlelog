import { Anchor, Box, Button, Center, Group, Loader, Stack, Table, Text } from "@mantine/core";
import { useEffect, useState } from "react";
import { locations } from "../../../../server/src/services/drone-weather/locations.ts";
import {
  DRONE_WEATHER,
  FMI_SOURCE,
  type ForecastHour,
  forecastSchema,
  sourcePage,
  stationTag,
} from "../../../../server/src/services/drone-weather/model.ts";
import type { WidgetViewProps } from "../../dashboard/registry.ts";
import { useLiveEvents } from "../../live-events.ts";
import { StaleNotice } from "../../StaleNotice.tsx";
import type { DroneWeatherConfig } from "./widget.ts";
import "./weather.css";

const surfaceRows = [
  ["Temperature", "Temperature (°C)"],
  ["FeelsLike", "Feels like (°C)"],
  ["DewPoint", "Dew point (°C)"],
  ["PrecipitationRate", "Rain (mm/h)"],
  ["Weather", "Weather code"],
  ["Visibility", "Visibility (m)"],
  ["CloudCeiling", "Cloud ceiling (m)"],
  ["WindGustMS", "Surface gust (m/s)"],
] as const;
const windRows = [
  ["WindSpeedMS", "Wind speed (m/s)"],
  ["WindDirection", "Wind direction (°)"],
  ["Temperature", "Temperature (°C)"],
] as const;
const day = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
const displayTime = (time: string) => `${day.format(new Date(time))} ${time.slice(11, 16)}`;
const hourMs = 60 * 60_000;

function WeatherRows({
  hours,
  level,
  rows,
}: {
  hours: ForecastHour[];
  level: string;
  rows: ReadonlyArray<readonly [string, string]>;
}) {
  return rows.map(([parameter, label]) => (
    <Table.Tr key={parameter}>
      <Table.Th scope="row">{label}</Table.Th>
      {hours.map(({ time, levels }) => (
        <Table.Td key={time}>{levels[level]?.[parameter] ?? "—"}</Table.Td>
      ))}
    </Table.Tr>
  ));
}

function LocationForecast({
  geoid,
  windLevel,
}: {
  geoid: string;
  windLevel: DroneWeatherConfig["windLevel"];
}) {
  const tag = stationTag(geoid);
  const { events, failed } = useLiveEvents({
    limit: 1,
    query: { types: DRONE_WEATHER, tags: tag, createdBy: FMI_SOURCE },
    match: (row) =>
      row.type === DRONE_WEATHER && row.createdBy === FMI_SOURCE && !!row.tags?.includes(tag),
  });
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(timer);
  }, []);

  if (!events)
    return (
      <Center h="100%">
        <Loader size="sm" />
      </Center>
    );
  const latest = events[0];
  const result = latest && forecastSchema.safeParse(latest.data);
  const forecast = result?.success && result.data.geoid === geoid ? result.data : undefined;
  const current = forecast?.hours.filter((hour) => Date.parse(hour.time) + hourMs > now) ?? [];
  const expired = !!forecast && current.length === 0;
  const hours = expired && forecast ? forecast.hours : current;
  return (
    <Stack h="100%" gap="xs" p="xs" style={{ minHeight: 0 }}>
      <Group justify="space-between" gap="xs">
        <Text fw={600} size="sm">
          {locations.get(geoid)}
        </Text>
        <Anchor href={sourcePage(geoid)} target="_blank" rel="noreferrer" size="xs">
          FMI Drone Forecast
        </Anchor>
      </Group>
      {failed && forecast && <StaleNotice />}
      {forecast ? (
        <>
          <Text size="xs" c={expired ? "orange" : "dimmed"}>
            {expired && "Forecast expired · "}Issued {displayTime(forecast.generatedAt)} UTC
          </Text>
          <Box style={{ minHeight: 0, overflow: "auto" }}>
            <Table
              aria-label={`Hourly forecast for ${locations.get(geoid)} in UTC`}
              className="drone-weather-table"
              fz="xs"
              verticalSpacing={3}
              horizontalSpacing="xs"
              stickyHeader
              withRowBorders
            >
              <Table.Thead>
                <Table.Tr>
                  <Table.Th scope="col">UTC</Table.Th>
                  {hours.map(({ time }) => (
                    <Table.Th scope="col" key={time}>
                      <time dateTime={time}>{displayTime(time)}</time>
                    </Table.Th>
                  ))}
                </Table.Tr>
              </Table.Thead>
              <Table.Tbody>
                <WeatherRows hours={hours} rows={surfaceRows} level="surface" />
                <Table.Tr>
                  <Table.Th scope="row" colSpan={hours.length + 1}>
                    At {windLevel.replace("m", " m")}
                  </Table.Th>
                </Table.Tr>
                <WeatherRows hours={hours} rows={windRows} level={windLevel} />
              </Table.Tbody>
            </Table>
          </Box>
        </>
      ) : (
        <Text c="dimmed" size="sm" role="status">
          {failed
            ? "Could not load forecast events."
            : latest
              ? "The latest forecast could not be read."
              : "Waiting for the first forecast. Collection starts when the dashboard is saved."}
        </Text>
      )}
    </Stack>
  );
}

export default function DroneWeatherView({
  config,
  onConfigure,
  dashboardIsTemplate,
}: WidgetViewProps<DroneWeatherConfig>) {
  if (!config.geoid)
    return (
      <Center h="100%">
        <Button variant="light" onClick={onConfigure}>
          Choose a forecast location
        </Button>
      </Center>
    );
  if (dashboardIsTemplate)
    return (
      <Center h="100%" p="xs">
        <Text size="sm" c="dimmed">
          Forecasts for {locations.get(config.geoid)} start when this template is used on a
          dashboard.
        </Text>
      </Center>
    );
  return <LocationForecast key={config.geoid} geoid={config.geoid} windLevel={config.windLevel} />;
}
