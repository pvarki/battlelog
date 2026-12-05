import "varlock/auto-load";
import { ecsFormat } from "@elastic/ecs-pino-format";
import pino from "pino";
import { ENV } from "varlock/env";

// The platform's collector reads one ECS JSON event per line from stdout.
export const logger = pino({
  ...ecsFormat({ serviceName: "battlelog", apmIntegration: false }),
  level: ENV.LOG_LEVEL,
});
