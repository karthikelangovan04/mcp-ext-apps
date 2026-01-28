# Weather Server Architecture & Data Flow

This document explains how the weather-server MCP App works, including its data flow, connection to the host, and the components involved.

## Table of Contents

1. [Overview](#overview)
2. [Architecture](#architecture)
3. [Components](#components)
4. [Data Flow](#data-flow)
5. [Connection to Host](#connection-to-host)
6. [Key Files](#key-files)
7. [How It All Works Together](#how-it-all-works-together)

---

## Overview

The weather-server is an MCP (Model Context Protocol) App Server that provides weather forecast functionality. It consists of:

- **MCP Server** (`server.ts`): Defines tools and resources, handles tool execution
- **React UI App** (`src/mcp-app.tsx`): Interactive weather display component
- **HTTP Server** (`main.ts`): Serves the MCP server over HTTP
- **Build System**: Compiles React app into a single HTML file for sandboxed execution

The server exposes two tools:
1. `geocode-location`: Converts location names to coordinates (no UI)
2. `get-forecast`: Fetches weather data and displays it in an interactive UI

---

## Architecture

### High-Level Architecture

```
┌─────────────────────────────────────────────────────────────┐
│                    MCP Host Application                    │
│                  (e.g., basic-host, Claude)                │
│                                                             │
│  ┌──────────────────────────────────────────────────────┐  │
│  │              Host Application                        │  │
│  │  - Connects to MCP Server                           │  │
│  │  - Manages iframe sandbox                          │  │
│  │  - Creates AppBridge                               │  │
│  └──────────────────────────────────────────────────────┘  │
│                          │                                  │
│                          │ HTTP/Streamable HTTP             │
│                          │                                  │
└──────────────────────────┼──────────────────────────────────┘
                           │
                           ▼
┌─────────────────────────────────────────────────────────────┐
│              Weather MCP Server (port 3006)                │
│                                                             │
│  ┌──────────────────────────────────────────────────────┐  │
│  │  main.ts                                            │  │
│  │  - HTTP Server (Express)                            │  │
│  │  - StreamableHTTPServerTransport                    │  │
│  │  - Creates server instance per request              │  │
│  └──────────────────────────────────────────────────────┘  │
│                          │                                  │
│                          ▼                                  │
│  ┌──────────────────────────────────────────────────────┐  │
│  │  server.ts                                          │  │
│  │  - McpServer instance                               │  │
│  │  - Tool handlers                                   │  │
│  │  - Resource handlers                               │  │
│  └──────────────────────────────────────────────────────┘  │
│                          │                                  │
│                          │ Tool Calls                      │
│                          │ Resource Requests               │
│                          ▼                                  │
│  ┌──────────────────────────────────────────────────────┐  │
│  │  External APIs                                      │  │
│  │  - NWS API (weather data)                           │  │
│  │  - Nominatim API (geocoding)                        │  │
│  │  - OpenWeatherMap (icons)                           │  │
│  └──────────────────────────────────────────────────────┘  │
└─────────────────────────────────────────────────────────────┘
                           │
                           │ UI Resource Request
                           │ (mcp-app.html)
                           ▼
┌─────────────────────────────────────────────────────────────┐
│              Sandboxed UI (Double Iframe)                  │
│                                                             │
│  ┌──────────────────────────────────────────────────────┐  │
│  │  Outer Iframe (port 8082)                           │  │
│  │  - sandbox.html                                     │  │
│  │  - CSP enforcement                                 │  │
│  │  - Message relay                                   │  │
│  └──────────────────────────────────────────────────────┘  │
│                          │                                  │
│                          │ postMessage                     │
│                          ▼                                  │
│  ┌──────────────────────────────────────────────────────┐  │
│  │  Inner Iframe (srcdoc)                             │  │
│  │  - mcp-app.html (compiled React app)                │  │
│  │  - React component (mcp-app.tsx)                    │  │
│  │  - AppBridge client                                │  │
│  └──────────────────────────────────────────────────────┘  │
└─────────────────────────────────────────────────────────────┘
```

### Double Iframe Sandbox Pattern

The host uses a **double-iframe sandbox pattern** for security:

1. **Outer iframe** (port 8082): Runs on separate origin, validates and relays messages
2. **Inner iframe** (srcdoc): Contains the actual React app, restricted by sandbox attributes

This ensures the UI cannot access the host's DOM, cookies, or JavaScript context.

---

## Components

### 1. MCP Server (`server.ts`)

**Purpose**: Defines the MCP server with tools and resources.

**Key Functions**:

- `createServer()`: Creates and configures the `McpServer` instance
- `registerAppTool()`: Registers tools (`geocode-location`, `get-forecast`)
- `registerAppResource()`: Registers the UI resource (`ui://get-forecast/mcp-app.html`)

**Tool: `geocode-location`**
- **Input**: `{ location: string }`
- **Output**: JSON with latitude, longitude, display name
- **No UI**: Returns data only

**Tool: `get-forecast`**
- **Input**: `{ location?: string, latitude?: number, longitude?: number }`
- **Output**: JSON with weather data + UI resource URI
- **Has UI**: Returns data AND references UI resource

**Resource: `ui://get-forecast/mcp-app.html`**
- **MIME Type**: `text/html;profile=mcp-app`
- **Content**: Compiled React app HTML
- **Metadata**: CSP configuration for external resources (weather icons)

### 2. HTTP Server (`main.ts`)

**Purpose**: Serves the MCP server over HTTP using Streamable HTTP transport.

**Key Functions**:

- `startStreamableHTTPServer()`: Creates Express app with MCP endpoint
- `startStdioServer()`: Alternative stdio transport for Claude Desktop
- `main()`: Entry point, chooses transport based on `--stdio` flag

**Endpoints**:
- `POST /mcp`: MCP protocol endpoint (Streamable HTTP)

**Transport**: Uses `StreamableHTTPServerTransport` for stateless HTTP communication.

### 3. React UI App (`src/mcp-app.tsx`)

**Purpose**: Interactive weather display component running in sandboxed iframe.

**Key Features**:

- Uses `useApp()` hook from `@modelcontextprotocol/ext-apps/react`
- Receives tool input via `ontoolinput` callback
- Receives tool result via `ontoolresult` callback
- Can call server tools via `app.callServerTool()`
- Displays weather data with icons, temperature, forecast

**State Management**:
- `toolResult`: Stores the tool call result
- `locationInput`: User-entered location
- `loading`: Loading state
- `hostContext`: Host-provided context (theme, safe areas, etc.)

**UI Components**:
- Search input for location
- Current weather display (temperature, condition, icon, wind)
- Forecast periods list

### 4. Build System

**Purpose**: Compiles React app into single HTML file for sandboxed execution.

**Build Process**:
1. TypeScript compilation (`tsc`)
2. Vite build with `vite-plugin-singlefile` (bundles into single HTML)
3. Server TypeScript compilation (`tsc -p tsconfig.server.json`)
4. Bun build for server files

**Output**: `dist/mcp-app.html` - Single-file HTML containing all React code

---

## Data Flow

### Flow 1: Initial Connection

```
1. Host Application starts
   └─> Connects to MCP server at http://localhost:3006/mcp
       └─> Uses StreamableHTTPClientTransport

2. Host calls listTools()
   └─> Server returns: ["geocode-location", "get-forecast"]
       └─> Host discovers get-forecast has UI (via _meta.ui.resourceUri)

3. User selects "get-forecast" tool
   └─> Host prepares to call tool
```

### Flow 2: Tool Call with UI

```
1. Host calls tool: get-forecast({ location: "San Francisco" })
   │
   ├─> Server executes tool handler
   │   ├─> Geocodes location via Nominatim API
   │   ├─> Fetches forecast from NWS API
   │   ├─> Processes weather data
   │   └─> Returns JSON result
   │
   └─> Host requests UI resource: ui://get-forecast/mcp-app.html
       └─> Server reads dist/mcp-app.html
           └─> Returns HTML + CSP metadata

2. Host creates sandboxed iframe
   │
   ├─> Loads outer iframe: http://localhost:8082/sandbox.html?csp=...
   │   └─> Outer iframe validates CSP and sets up message relay
   │
   └─> Creates AppBridge instance
       └─> Connects via PostMessageTransport

3. Host sends UI HTML to sandbox
   │
   └─> AppBridge.sendSandboxResourceReady({ html, csp, permissions })
       └─> Outer iframe creates inner iframe with srcdoc=html
           └─> Inner iframe loads React app

4. React app initializes
   │
   ├─> useApp() hook creates App instance
   │   └─> App connects to AppBridge via postMessage
   │
   └─> App sends initialize request
       └─> Host responds with capabilities
           └─> App is ready

5. Host sends tool input to app
   │
   └─> AppBridge.sendToolInput({ arguments: { location: "San Francisco" } })
       └─> App receives via ontoolinput callback
           └─> Updates locationInput state

6. Host sends tool result to app
   │
   └─> AppBridge.sendToolResult(result)
       └─> App receives via ontoolresult callback
           └─> Parses JSON and updates weatherData state
               └─> React re-renders with weather information
```

### Flow 3: User Interaction (Refresh Weather)

```
1. User types location and clicks "Get Weather"
   │
   └─> handleGetForecast() called

2. App calls server tool
   │
   └─> app.callServerTool({
         name: "get-forecast",
         arguments: { location: "New York" }
       })
       │
       └─> AppBridge proxies request to host
           └─> Host forwards to MCP server
               └─> Server executes tool handler
                   └─> Returns result

3. Result flows back
   │
   └─> Host receives result
       └─> AppBridge.sendToolResult(result)
           └─> App receives via ontoolresult
               └─> Updates UI with new weather data
```

### Flow 4: External API Calls

```
Server Tool Handler (get-forecast)
│
├─> If location provided (not coordinates):
│   └─> Nominatim API Request
│       URL: https://nominatim.openstreetmap.org/search?q=...
│       └─> Returns: { lat, lon, display_name }
│
├─> NWS API Request (points endpoint)
│   URL: https://api.weather.gov/points/{lat},{lon}
│   └─> Returns: { properties: { forecast: "url" } }
│
└─> NWS API Request (forecast endpoint)
    URL: {forecast_url}
    └─> Returns: { properties: { periods: [...] } }
        └─> Processed into weather data structure
```

---

## Connection to Host

### AppBridge: The Communication Bridge

The `AppBridge` class (from `@modelcontextprotocol/ext-apps/app-bridge`) is the core component that enables communication between the host and the sandboxed app.

**Host Side** (`basic-host/src/implementation.ts`):

```typescript
// Create AppBridge instance
const appBridge = new AppBridge(
  serverInfo.client,  // MCP client
  IMPLEMENTATION,      // Host info
  capabilities,        // Server capabilities
  { hostContext }     // Initial host context
);

// Connect via postMessage
await appBridge.connect(
  new PostMessageTransport(iframe.contentWindow!, iframe.contentWindow!)
);

// Send UI HTML to app
await appBridge.sendSandboxResourceReady({ html, csp, permissions });

// Send tool input
appBridge.sendToolInput({ arguments: input });

// Send tool result
appBridge.sendToolResult(result);
```

**App Side** (`src/mcp-app.tsx`):

```typescript
// Use App hook
const { app } = useApp({
  appInfo: { name: "Weather App", version: "1.0.0" },
  capabilities: {},
  onAppCreated: (app) => {
    // Receive tool input
    app.ontoolinput = async (input) => {
      // Handle input
    };
    
    // Receive tool result
    app.ontoolresult = async (result) => {
      // Update UI
    };
    
    // Call server tool
    const result = await app.callServerTool({
      name: "get-forecast",
      arguments: { location: "..." }
    });
  }
});
```

### Message Protocol

Communication uses JSON-RPC 2.0 over `postMessage`:

**Request Format**:
```json
{
  "jsonrpc": "2.0",
  "id": 1,
  "method": "ui/initialize",
  "params": { ... }
}
```

**Response Format**:
```json
{
  "jsonrpc": "2.0",
  "id": 1,
  "result": { ... }
}
```

**Notification Format**:
```json
{
  "jsonrpc": "2.0",
  "method": "ui/tool-input",
  "params": { ... }
}
```

### Security: CSP (Content Security Policy)

The server defines CSP metadata in the resource:

```typescript
const cspMeta = {
  ui: {
    csp: {
      resourceDomains: ["https://openweathermap.org"],  // Allow weather icons
    },
  },
};
```

The host applies this CSP via HTTP headers in the sandbox server, preventing the UI from loading resources from unauthorized domains.

---

## Key Files

### `server.ts`
- **Purpose**: MCP server definition
- **Exports**: `createServer()` function
- **Key Features**:
  - Tool registration (`geocode-location`, `get-forecast`)
  - Resource registration (UI HTML)
  - External API integration (NWS, Nominatim)
  - CSP metadata configuration

### `main.ts`
- **Purpose**: HTTP server entry point
- **Exports**: `startStreamableHTTPServer()`, `startStdioServer()`
- **Key Features**:
  - Express app setup
  - Streamable HTTP transport
  - CORS configuration
  - Graceful shutdown handling

### `src/mcp-app.tsx`
- **Purpose**: React UI component
- **Key Features**:
  - Weather data display
  - Location search
  - Server tool calling
  - Host context integration

### `src/mcp-app.module.css`
- **Purpose**: Component styles
- **Key Features**:
  - Responsive layout
  - Theme-aware colors
  - Weather icon styling

### `package.json`
- **Purpose**: Project configuration
- **Key Scripts**:
  - `build`: Compiles everything
  - `dev`: Watch mode for development
  - `start`: Build and run server

---

## How It All Works Together

### Complete Lifecycle Example

**Scenario**: User asks Claude "What's the weather in San Francisco?"

1. **Claude calls tool**:
   ```json
   {
     "name": "get-forecast",
     "arguments": { "location": "San Francisco" }
   }
   ```

2. **MCP Server receives request** (`server.ts`):
   - Geocodes "San Francisco" → (37.7749, -122.4194)
   - Fetches NWS forecast data
   - Returns JSON with weather data
   - Returns UI resource URI: `ui://get-forecast/mcp-app.html`

3. **Host requests UI resource**:
   - Reads `dist/mcp-app.html` (compiled React app)
   - Returns HTML + CSP metadata

4. **Host creates sandbox**:
   - Creates outer iframe → `http://localhost:8082/sandbox.html`
   - Creates AppBridge instance
   - Connects via PostMessageTransport

5. **Host sends UI to sandbox**:
   - `appBridge.sendSandboxResourceReady({ html, csp })`
   - Outer iframe creates inner iframe with `srcdoc=html`

6. **React app initializes** (`mcp-app.tsx`):
   - `useApp()` creates App instance
   - App connects to AppBridge
   - Initialization handshake completes

7. **Host sends tool input**:
   - `appBridge.sendToolInput({ arguments: { location: "San Francisco" } })`
   - App receives via `ontoolinput` → updates `locationInput` state

8. **Host sends tool result**:
   - `appBridge.sendToolResult(result)`
   - App receives via `ontoolresult` → parses JSON → updates `weatherData` state

9. **React renders UI**:
   - Displays current temperature, condition, icon
   - Shows forecast periods
   - User can search for new location

10. **User searches new location**:
    - Types "New York" → clicks "Get Weather"
    - App calls `app.callServerTool({ name: "get-forecast", arguments: { location: "New York" } })`
    - Request flows: App → AppBridge → Host → MCP Server → NWS API
    - Result flows back: NWS API → MCP Server → Host → AppBridge → App
    - UI updates with New York weather

### Key Design Patterns

#### 1. Stateless Server Pattern

**What it is**: Each HTTP request creates a completely new `McpServer` instance, rather than reusing a shared instance across requests.

**Implementation** (`main.ts`):
```typescript
app.all("/mcp", async (req: Request, res: Response) => {
  // NEW server instance created for EVERY request
  const server = createServer();
  const transport = new StreamableHTTPServerTransport({
    sessionIdGenerator: undefined,  // No session persistence
  });

  res.on("close", () => {
    // Clean up when request completes
    transport.close().catch(() => {});
    server.close().catch(() => {});
  });

  await server.connect(transport);
  await transport.handleRequest(req, res, req.body);
});
```

**Why stateless?**

1. **Scalability**: No shared state means the server can handle concurrent requests without synchronization concerns. Each request is independent.

2. **Isolation**: Each tool call runs in its own isolated context. If one request fails or crashes, it doesn't affect others.

3. **Simplicity**: No need to manage session state, connection pooling, or cleanup between requests. The server instance lifecycle matches the HTTP request lifecycle.

4. **Stateless HTTP**: Aligns with HTTP's stateless nature. The server can be easily load-balanced across multiple instances.

**Trade-offs**:
- **Pros**: Simple, scalable, fault-tolerant
- **Cons**: Cannot maintain state between requests (but this is intentional - MCP tools should be stateless)

**Comparison with Stateful Pattern**:
```
Stateful (NOT used):
┌─────────────┐
│ HTTP Server │
└──────┬──────┘
       │
       ▼
┌─────────────┐
│ Shared      │  ← Single instance reused
│ McpServer   │     across all requests
└─────────────┘     (requires locking, cleanup)

Stateless (USED):
┌─────────────┐
│ HTTP Server │
└──────┬──────┘
       │
       ├── Request 1 ──► ┌─────────────┐
       │                 │ McpServer  │  ← New instance
       │                 │ Instance 1  │     per request
       │                 └─────────────┘
       │
       ├── Request 2 ──► ┌─────────────┐
       │                 │ McpServer  │  ← Independent
       │                 │ Instance 2  │     instances
       │                 └─────────────┘
       │
       └── Request 3 ──► ┌─────────────┐
                         │ McpServer  │
                         │ Instance 3  │
                         └─────────────┘
```

#### 2. Sandboxed UI: Double-Iframe Pattern

**What it is**: A two-layer iframe architecture that isolates untrusted UI code from the host application using origin separation and Content Security Policy (CSP).

**Architecture Layers**:
```
┌─────────────────────────────────────────┐
│ Host Application (port 3003)            │
│ - Owns the page                        │
│ - Has access to all host APIs          │
│ - Manages user data                    │
└──────────────┬──────────────────────────┘
               │
               │ Creates outer iframe
               │ Origin: http://localhost:8082
               ▼
┌─────────────────────────────────────────┐
│ Outer Iframe (port 8082)               │
│ - Different origin from host           │
│ - Validates referrer                   │
│ - Enforces CSP via HTTP headers        │
│ - Relays messages bidirectionally      │
│ - Cannot access host's window.top       │
└──────────────┬──────────────────────────┘
               │
               │ Creates inner iframe
               │ Uses srcdoc attribute
               ▼
┌─────────────────────────────────────────┐
│ Inner Iframe (srcdoc)                   │
│ - Contains untrusted React app          │
│ - Sandbox attributes restrict access    │
│ - CSP further restricts resources       │
│ - Cannot access outer iframe's context  │
└─────────────────────────────────────────┘
```

**Why two iframes?**

**Security Defense in Depth**:

1. **Origin Isolation** (Outer iframe):
   - Host runs on `http://localhost:3003`
   - Outer iframe runs on `http://localhost:8082` (different origin)
   - **Same-Origin Policy** prevents the outer iframe from accessing the host's DOM, cookies, localStorage, or JavaScript context
   - Even if malicious code escapes the inner iframe, it's still isolated from the host

2. **Sandbox Attributes** (Inner iframe):
   ```html
   <iframe sandbox="allow-scripts allow-same-origin allow-forms"
           srcdoc="<html>...</html>">
   ```
   - `allow-scripts`: Allows JavaScript execution
   - `allow-same-origin`: Allows same-origin requests (needed for React)
   - `allow-forms`: Allows form submission
   - **Missing permissions**: No `allow-top-navigation`, `allow-popups`, etc. - prevents escape

3. **CSP Enforcement** (HTTP Headers):
   ```typescript
   // Sandbox server sets CSP via HTTP headers (tamper-proof)
   res.setHeader("Content-Security-Policy", 
     "default-src 'self' 'unsafe-inline'; " +
     "img-src 'self' data: blob: https://openweathermap.org; " +
     "connect-src 'self'; " +
     "frame-src 'none'; " +
     "object-src 'none'"
   );
   ```
   - Prevents loading resources from unauthorized domains
   - Blocks inline scripts (except where needed)
   - Prevents iframe embedding (defense against clickjacking)
   - Blocks plugins (`object-src 'none'`)

**Security Validation** (`sandbox.ts`):
```typescript
// Verify iframe isolation is working
try {
  window.top!.alert("If you see this, sandbox is broken");
  throw "FAIL";
} catch (e) {
  if (e === "FAIL") {
    throw new Error("The sandbox is not setup securely.");
  }
  // Expected: SecurityError confirms proper sandboxing
}

// Validate referrer to ensure only allowed hosts can embed
const ALLOWED_REFERRER_PATTERN = /^http:\/\/(localhost|127\.0\.0\.1)(:|\/|$)/;
if (!document.referrer.match(ALLOWED_REFERRER_PATTERN)) {
  throw new Error("Embedding domain not allowed");
}
```

**Message Relay**:
The outer iframe acts as a **secure message proxy**:
- Validates all messages before relaying
- Only forwards messages that match the protocol
- Blocks any attempts to access parent windows directly

**Attack Scenarios Prevented**:

1. **XSS Attack**: Malicious script in UI tries to access `window.parent` → Blocked by same-origin policy
2. **Cookie Theft**: UI tries to read host cookies → Blocked by origin isolation
3. **DOM Manipulation**: UI tries to modify host DOM → Blocked by origin isolation
4. **Data Exfiltration**: UI tries to load external scripts → Blocked by CSP
5. **Clickjacking**: UI tries to embed host in iframe → Blocked by CSP `frame-src 'none'`

**Trade-offs**:
- **Pros**: Maximum security, prevents all common web attacks
- **Cons**: More complex setup, requires separate sandbox server, slight performance overhead

**Single Iframe Alternative (NOT used - insecure)**:
```
Host ──► Single Iframe (untrusted code)
         ❌ Can access host via window.parent
         ❌ Can read cookies via document.cookie
         ❌ Can manipulate host DOM
```

**Double Iframe (USED - secure)**:
```
Host ──► Outer Iframe (different origin) ──► Inner Iframe (sandboxed)
         ✅ Cannot access host (different origin)
         ✅ Validates and relays messages only
         ✅ Inner iframe cannot escape (sandbox attributes)
```

#### 3. Bidirectional Communication

App can call server tools, host sends updates via AppBridge protocol.

#### 4. Resource-Based UI

UI is a resource (`ui://get-forecast/mcp-app.html`), not a separate service. The host requests it via MCP's `readResource` method.

#### 5. CSP Enforcement

Content Security Policy prevents unauthorized resource loading. Defined in resource metadata, enforced via HTTP headers in sandbox server.

---

## Summary

The weather-server demonstrates a complete MCP App implementation:

- **Server**: Defines tools and resources, integrates with external APIs
- **UI**: React component running in secure sandbox
- **Host**: Manages connection, sandbox, and communication bridge
- **Security**: Double-iframe pattern + CSP enforcement
- **Communication**: JSON-RPC over postMessage via AppBridge

The architecture enables secure, interactive UIs that can be embedded in any MCP-compatible host (Claude Desktop, VS Code, custom hosts, etc.).
