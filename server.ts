import { registerAppResource, registerAppTool, RESOURCE_MIME_TYPE } from "@modelcontextprotocol/ext-apps/server";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { CallToolResult, ReadResourceResult } from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";
import fs from "node:fs/promises";
import path from "node:path";

// Fetch is available globally in Node.js 18+
declare const fetch: typeof globalThis.fetch;

// Works both from source (server.ts) and compiled (dist/server.js)
const DIST_DIR = import.meta.filename.endsWith(".ts")
  ? path.join(import.meta.dirname, "dist")
  : import.meta.dirname;

const NWS_API_BASE = "https://api.weather.gov";
const USER_AGENT = "weather-app/1.0";

async function makeNwsRequest(url: string): Promise<Record<string, unknown> | null> {
  const headers = { "User-Agent": USER_AGENT, "Accept": "application/geo+json" };
  try {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 30000);
    const response = await fetch(url, { headers, signal: controller.signal });
    clearTimeout(timeoutId);
    if (!response.ok) return null;
    return (await response.json()) as Record<string, unknown>;
  } catch {
    return null;
  }
}

async function makeNominatimRequest(url: string): Promise<Array<Record<string, unknown>> | null> {
  const headers = { "User-Agent": USER_AGENT, "Accept": "application/json" };
  try {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 30000);
    const response = await fetch(url, { headers, signal: controller.signal });
    clearTimeout(timeoutId);
    if (!response.ok) return null;
    return (await response.json()) as Array<Record<string, unknown>>;
  } catch {
    return null;
  }
}

/**
 * Creates a new MCP server instance with tools and resources registered.
 */
export function createServer(): McpServer {
  const server = new McpServer({
    name: "Weather MCP App Server",
    version: "1.0.0",
  });

  // Resource URI for the weather UI
  const resourceUri = "ui://get-forecast/mcp-app.html";

  // Register geocode_location tool (no UI, just returns coordinates)
  registerAppTool(server,
    "geocode-location",
    {
      title: "Geocode Location",
      description: "Convert a location name (city, address, etc.) to latitude and longitude coordinates.",
      inputSchema: z.object({
        location: z.string().describe("The location name, city, address, or place (e.g., 'San Francisco', 'New York, NY', 'Paris, France')"),
      }),
      _meta: {},
    },
    async (args): Promise<CallToolResult> => {
      const { location } = args as { location: string };
      const baseUrl = "https://nominatim.openstreetmap.org/search";
      const params = new URLSearchParams({
        q: location,
        format: "json",
        limit: "1",
        addressdetails: "1",
      });
      const url = `${baseUrl}?${params.toString()}`;
      const data = await makeNominatimRequest(url);

      if (!data || data.length === 0) {
        return {
          content: [{
            type: "text",
            text: JSON.stringify({
              error: `Could not find location: ${location}. Please try a different location name or be more specific.`,
            }),
          }],
        };
      }

      const result = data[0] as Record<string, unknown>;
      return {
        content: [{
          type: "text",
          text: JSON.stringify({
            latitude: parseFloat(result.lat as string),
            longitude: parseFloat(result.lon as string),
            display_name: (result.display_name as string) || location,
            location_type: (result.type as string) || "unknown",
            importance: (result.importance as number) || 0,
          }),
        }],
      };
    },
  );

  // Register get_forecast tool with UI
  registerAppTool(server,
    "get-forecast",
    {
      title: "Get Weather Forecast",
      description: "Get weather forecast for a location. You can provide either coordinates (latitude/longitude) or a location name (city, address, etc.). If a location name is provided, it will be geocoded automatically.",
      inputSchema: z.object({
        location: z.string().optional().describe("Location name (city, address, etc.) - e.g., 'San Francisco', 'New York, NY'. If provided, coordinates will be ignored."),
        latitude: z.number().optional().describe("Latitude of the location (required if location is not provided)"),
        longitude: z.number().optional().describe("Longitude of the location (required if location is not provided)"),
      }).refine(
        (data) => data.location || (data.latitude !== undefined && data.longitude !== undefined),
        {
          message: "Either 'location' or both 'latitude' and 'longitude' must be provided",
        }
      ),
      _meta: { ui: { resourceUri } },
    },
    async (args): Promise<CallToolResult> => {
      const { location, latitude: providedLat, longitude: providedLon } = args as { 
        location?: string; 
        latitude?: number; 
        longitude?: number;
      };
      
      let latitude: number;
      let longitude: number;
      
      // If location is provided, geocode it first
      if (location) {
        const baseUrl = "https://nominatim.openstreetmap.org/search";
        const params = new URLSearchParams({
          q: location,
          format: "json",
          limit: "1",
          addressdetails: "1",
        });
        const url = `${baseUrl}?${params.toString()}`;
        const geocodeData = await makeNominatimRequest(url);

        if (!geocodeData || geocodeData.length === 0) {
          return {
            content: [{
              type: "text",
              text: JSON.stringify({
                error: `Could not find location: ${location}. Please try a different location name or be more specific.`,
              }),
            }],
          };
        }

        const result = geocodeData[0] as Record<string, unknown>;
        latitude = parseFloat(result.lat as string);
        longitude = parseFloat(result.lon as string);
      } else if (providedLat !== undefined && providedLon !== undefined) {
        latitude = providedLat;
        longitude = providedLon;
      } else {
        return {
          content: [{
            type: "text",
            text: JSON.stringify({
              error: "Either 'location' or both 'latitude' and 'longitude' must be provided",
            }),
          }],
        };
      }
      const lat = Math.round(latitude * 10000) / 10000;
      const lon = Math.round(longitude * 10000) / 10000;

      // Get forecast grid endpoint
      const pointsUrl = `${NWS_API_BASE}/points/${lat},${lon}`;
      const pointsData = await makeNwsRequest(pointsUrl);

      if (!pointsData) {
        return {
          content: [{
            type: "text",
            text: JSON.stringify({ error: "Unable to fetch forecast data for this location." }),
          }],
        };
      }

      // Extract location information
      const pointsProps = pointsData.properties as Record<string, unknown>;
      const relativeLocation = pointsProps?.relativeLocation as Record<string, unknown> | undefined;
      const relProps = relativeLocation?.properties as Record<string, unknown> | undefined;
      const city = (relProps?.city as string) || "";
      const state = (relProps?.state as string) || "";
      const locationName = city && state ? `${city}, ${state}` : `${latitude}, ${longitude}`;

      // Get forecast URL
      const forecastUrl = pointsProps.forecast as string;
      const forecastData = await makeNwsRequest(forecastUrl);

      if (!forecastData) {
        return {
          content: [{
            type: "text",
            text: JSON.stringify({ error: "Unable to fetch detailed forecast." }),
          }],
        };
      }

      const forecastProps = forecastData.properties as Record<string, unknown>;
      const periods = forecastProps.periods as Array<Record<string, unknown>> | undefined;
      const current = periods?.[0] as Record<string, unknown> | undefined;
      if (!current) {
        return {
          content: [{
            type: "text",
            text: JSON.stringify({ error: "No forecast data available." }),
          }],
        };
      }

      const tempF = current.temperature as number;
      const tempC = Math.round((tempF - 32) * 5 / 9 * 10) / 10;

      // Extract conditions
      const detailed = (current.detailedForecast as string).toLowerCase();
      let conditions = "clear";
      if (detailed.includes("rain") || detailed.includes("shower")) {
        conditions = "rain";
      } else if (detailed.includes("cloud") || detailed.includes("overcast")) {
        conditions = "cloudy";
      } else if (detailed.includes("snow")) {
        conditions = "snow";
      } else if (detailed.includes("storm") || detailed.includes("thunder")) {
        conditions = "storm";
      } else if (detailed.includes("sunny") || detailed.includes("clear")) {
        conditions = "clear";
      }

      // Extract wind speed
      const windSpeedText = current.windSpeed as string;
      const windMatch = windSpeedText.match(/(\d+)/);
      const windSpeed = windMatch ? parseInt(windMatch[1]) : 0;

      // Map conditions to weather icon URLs
      const iconMap: Record<string, string> = {
        clear: "https://openweathermap.org/img/wn/01d@2x.png",
        cloudy: "https://openweathermap.org/img/wn/03d@2x.png",
        rain: "https://openweathermap.org/img/wn/09d@2x.png",
        snow: "https://openweathermap.org/img/wn/13d@2x.png",
        storm: "https://openweathermap.org/img/wn/11d@2x.png",
      };
      const iconUrl = iconMap[conditions] || iconMap.clear;

      const result = {
        temperature: tempC,
        temperatureC: `${tempC}°C`,
        temperatureF: `${tempF}°F`,
        temperature_f: tempF,
        conditions,
        condition: conditions.charAt(0).toUpperCase() + conditions.slice(1),
        iconUrl,
        humidity: 0,
        windSpeed,
        windSpeedText: windSpeedText,
        windDirection: current.windDirection as string,
        feelsLike: tempC,
        location: locationName,
        periods: (periods || []).slice(0, 5).map((p) => ({
          name: p.name as string,
          temperature: p.temperature as number,
          temperatureUnit: p.temperatureUnit as string,
          windSpeed: p.windSpeed as string,
          windDirection: p.windDirection as string,
          forecast: p.detailedForecast as string,
          conditions,
        })),
      };

      return {
        content: [{
          type: "text",
          text: JSON.stringify(result),
        }],
      };
    },
  );

  // CSP metadata to allow loading weather icons from OpenWeatherMap
  const cspMeta = {
    ui: {
      csp: {
        // Allow loading weather icon images from OpenWeatherMap
        resourceDomains: [
          "https://openweathermap.org",
        ],
      },
    },
  };

  // Register the resource for the UI
  registerAppResource(server,
    resourceUri,
    resourceUri,
    { mimeType: RESOURCE_MIME_TYPE },
    async (): Promise<ReadResourceResult> => {
      const html = await fs.readFile(path.join(DIST_DIR, "mcp-app.html"), "utf-8");
      return {
        contents: [
          {
            uri: resourceUri,
            mimeType: RESOURCE_MIME_TYPE,
            text: html,
            _meta: cspMeta,
          },
        ],
      };
    },
  );

  return server;
}
