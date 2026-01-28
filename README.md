# Weather MCP App Server

A weather MCP App Server that provides weather forecasts using the National Weather Service API.

## Features

- **Geocode Location**: Convert location names to coordinates using OpenStreetMap Nominatim API
- **Get Forecast**: Retrieve weather forecasts with interactive UI displaying:
  - Current temperature and conditions
  - Weather icons
  - Wind speed and direction
  - Multi-period forecast

## Tools

### `geocode-location`

Converts a location name (city, address, etc.) to latitude and longitude coordinates.

**Input:**
- `location` (string): The location name (e.g., "San Francisco", "New York, NY")

**Output:**
- JSON with latitude, longitude, display name, and location type

### `get-forecast`

Gets weather forecast for a location. Returns JSON data with an interactive UI.

**Input:**
- `latitude` (number): Latitude of the location
- `longitude` (number): Longitude of the location

**Output:**
- JSON with current conditions, temperature, wind, and forecast periods
- Interactive UI component displaying the weather data

## Getting Started

### Installation

```bash
npm install
```

### Development

```bash
npm run dev
```

### Build

```bash
npm run build
```

### Run

```bash
npm start
```

## Usage with Claude Desktop

Add to your Claude Desktop MCP configuration:

```json
{
  "mcpServers": {
    "weather": {
      "command": "bash",
      "args": [
        "-c",
        "cd ~/code/ext-apps/examples/weather-server && npm run build >&2 && node dist/index.js --stdio"
      ]
    }
  }
}
```

## API Credits

- **National Weather Service API**: Free weather data for US locations
- **OpenStreetMap Nominatim**: Free geocoding service
- **OpenWeatherMap Icons**: Weather icons (used for display)
