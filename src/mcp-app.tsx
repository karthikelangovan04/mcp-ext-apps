/**
 * @file Weather App using MCP Apps SDK + React.
 */
import type { McpUiHostContext } from "@modelcontextprotocol/ext-apps";
import { useApp } from "@modelcontextprotocol/ext-apps/react";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { StrictMode, useCallback, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import styles from "./mcp-app.module.css";

interface WeatherData {
  temperature: number;
  temperatureC: string;
  temperatureF: string;
  conditions: string;
  condition: string;
  iconUrl: string;
  windSpeed: number;
  windSpeedText: string;
  windDirection: string;
  location: string;
  periods: Array<{
    name: string;
    temperature: number;
    temperatureUnit: string;
    windSpeed: string;
    windDirection: string;
    forecast: string;
    conditions: string;
  }>;
  error?: string;
}

function extractWeatherData(callToolResult: CallToolResult): WeatherData | null {
  const textContent = callToolResult.content?.find((c) => c.type === "text");
  if (!textContent || textContent.type !== "text") return null;
  try {
    return JSON.parse(textContent.text);
  } catch {
    return null;
  }
}

function WeatherApp() {
  const [toolResult, setToolResult] = useState<CallToolResult | null>(null);
  const [hostContext, setHostContext] = useState<McpUiHostContext | undefined>();
  const [locationInput, setLocationInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [imageError, setImageError] = useState(false);

  const { app, error } = useApp({
    appInfo: { name: "Weather App", version: "1.0.0" },
    capabilities: {},
    onAppCreated: (app) => {
      app.onteardown = async () => {
        console.info("App is being torn down");
        return {};
      };
      app.ontoolinput = async (input) => {
        console.info("Received tool call input:", input);
        // When called from agent (Claude Desktop, etc.), extract location from input
        const args = input.arguments as { location?: string; latitude?: number; longitude?: number };
        if (args.location) {
          setLocationInput(args.location);
          // Optionally auto-fetch if location is provided
          // The result will come via ontoolresult, so we don't need to call here
        } else if (args.latitude !== undefined && args.longitude !== undefined) {
          // If coordinates provided, we can't use them in the input field
          // but the result will still come via ontoolresult
        }
        setLoading(true);
      };
      app.ontoolresult = async (result) => {
        console.info("Received tool call result:", result);
        setToolResult(result);
        setLoading(false);
      };
      app.ontoolcancelled = () => {
        console.info("Tool call cancelled");
        setLoading(false);
      };
      app.onerror = console.error;
      app.onhostcontextchanged = (params) => {
        setHostContext((prev) => ({ ...prev, ...params }));
      };
    },
  });

  useEffect(() => {
    if (app) {
      setHostContext(app.getHostContext());
    }
  }, [app]);

  const handleGetForecast = useCallback(async () => {
    if (!app || !locationInput.trim()) return;
    
    try {
      setLoading(true);
      // Call get-forecast with location string - it will geocode internally
      const forecastResult = await app.callServerTool({
        name: "get-forecast",
        arguments: {
          location: locationInput,
        },
      });
      
      setToolResult(forecastResult);
      setImageError(false); // Reset image error on new data
    } catch (e) {
      console.error(e);
      alert("Error fetching weather data");
    } finally {
      setLoading(false);
    }
  }, [app, locationInput]);

  if (error) return <div><strong>ERROR:</strong> {error.message}</div>;
  if (!app) return <div>Connecting...</div>;

  const weatherData = toolResult ? extractWeatherData(toolResult) : null;

  return (
    <main
      className={styles.main}
      style={{
        paddingTop: hostContext?.safeAreaInsets?.top,
        paddingRight: hostContext?.safeAreaInsets?.right,
        paddingBottom: hostContext?.safeAreaInsets?.bottom,
        paddingLeft: hostContext?.safeAreaInsets?.left,
      }}
    >
      <div className={styles.search}>
        <input
          type="text"
          placeholder="Enter city or location..."
          value={locationInput}
          onChange={(e) => setLocationInput(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && handleGetForecast()}
          disabled={loading}
        />
        <button onClick={handleGetForecast} disabled={loading || !locationInput.trim()}>
          {loading ? "Loading..." : "Get Weather"}
        </button>
      </div>

      {weatherData?.error && (
        <div className={styles.error}>{weatherData.error}</div>
      )}

      {weatherData && !weatherData.error && (
        <div className={styles.weather}>
          <div className={styles.current}>
            <h2>{weatherData.location}</h2>
            <div className={styles.tempRow}>
              {!imageError ? (
                <img 
                  src={weatherData.iconUrl} 
                  alt={weatherData.condition} 
                  className={styles.icon}
                  onError={() => setImageError(true)}
                />
              ) : (
                <div className={styles.iconPlaceholder}>{weatherData.condition}</div>
              )}
              <div>
                <div className={styles.temperature}>{weatherData.temperatureC}</div>
                <div className={styles.condition}>{weatherData.condition}</div>
              </div>
            </div>
            <div className={styles.details}>
              <div>
                <strong>Wind:</strong> {weatherData.windSpeedText} {weatherData.windDirection}
              </div>
            </div>
          </div>

          {weatherData.periods && weatherData.periods.length > 0 && (
            <div className={styles.forecast}>
              <h3>Forecast</h3>
              <div className={styles.periods}>
                {weatherData.periods.map((period, idx) => (
                  <div key={idx} className={styles.period}>
                    <div className={styles.periodName}>{period.name}</div>
                    <div className={styles.periodTemp}>
                      {period.temperature}°{period.temperatureUnit}
                    </div>
                    <div className={styles.periodForecast}>{period.forecast}</div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </main>
  );
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <WeatherApp />
  </StrictMode>,
);
