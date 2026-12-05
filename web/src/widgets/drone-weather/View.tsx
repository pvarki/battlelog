import "./weather.css";
import { Anchor, Button, Center, Group, Loader, Stack, Text } from "@mantine/core";
import { useEffect, useState } from "react";
import { locations } from "../../../../server/src/services/drone-weather/locations.ts";
import {
  DRONE_WEATHER,
  FMI_SOURCE,
  forecastSchema,
  sourcePage,
  stationTag,
} from "../../../../server/src/services/drone-weather/model.ts";
import { StaleNotice } from "../../components/StaleNotice.tsx";
import type { WidgetViewProps } from "../../dashboard/registry.ts";
import { useLiveEvents } from "../../events/live-events.ts";
import { ForecastTable } from "./ForecastTable.tsx";
import type { DroneWeatherConfig } from "./widget.ts";

const displayTime = (time: string) =>
  `${time.slice(8, 10)}.${time.slice(5, 7)}.${time.slice(0, 4)} ${time.slice(11, 19)} UTC`;
const hourMs = 60 * 60_000;

function LocationForecast({ geoid }: { geoid: string }) {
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
  const expired = forecast?.hours.every((hour) => Date.parse(hour.time) + hourMs <= now);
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
            {expired && "Forecast expired · "}Generated at {displayTime(forecast.generatedAt)}
          </Text>
          <ForecastTable forecast={forecast} location={locations.get(geoid) ?? geoid} />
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
  return <LocationForecast key={config.geoid} geoid={config.geoid} />;
}
