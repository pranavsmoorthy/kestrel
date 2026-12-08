/** 
 * Defines the types of possible HTTP methods to use. 
 * Includes get, post, put, patch, delete
 * */
export type HttpMethod = 
  /** GET HTTP method    */ 'GET'   | 
  /** POST HTTP method   */ 'POST'  | 
  /** PUT HTTP method    */ 'PUT'   | 
  /** PATCH HTTP method  */ 'PATCH' |
  /** DELETE HTTP method */ 'DELETE';

/** A generic JSON schema object */
export type JsonSchema = Record<string, unknown>;

/** Defines where the parameter can be in a request */
export type ParameterLocation = 'path' | 'query' | 'header';

/**
 * Defines a parameter, including its name, location, 
 * whether it's required, and the schema
 */
export interface ParameterSpec {
  /** Name of the parameter             */ name: string;
  /** Where the parameter is            */ in: ParameterLocation;
  /** Whether the parameter is required */ required: boolean;
  /** The JSON Schema used              */ schema?: JsonSchema;
}

/** The clean, flattened description of one route */
export interface EndpointSpec {
  /** The HTTP Method                       */ method: HttpMethod;
  /** The path of the endpoint              */ path: string;
  /** The description of a string, optional */ summary?: string;
  /** Whether it requires authentication    */ requiresAuth: boolean;
  /** The parameters needed                 */ parameters: ParameterSpec[];
  /** The request schema                    */ requestBodySchema?: JsonSchema;
  /** The response schema                   */ responseSchemas: Record<string, JsonSchema>;
}

/** The exact outbound HTTP request Kestrel sends */
export interface ProbeRequest {
  /** The HTTP Method used       */ method: HttpMethod;
  /** The URL of the request     */ url: string;
  /** The headers of the request */ headers: Record<string, string>;
  /** The body of the request    */ body?: unknown;
}

/** What came back from the server after the probe request */
export interface ProbeResult {
  /** HTTP Status, null if failed        */ request: ProbeRequest;
  /** Status of response, null if failed */ status: number | null;
  /** The latency of the response        */ latencyMs: number;
  /** The response headers               */ responseHeaders: Record<string, string>;
  /** The response body                  */ responseBody: unknown;
  /** The raw body                       */ rawBody?: string;
  /** The error string                   */ error?: string;
}

/** Error for schema mismatch */
export interface SchemaViolation {
  /** Endpoint of violation        */ instancePath: string;
  /** Description of the violation */ message: string;
  /** Violation keyword            */ keyword?: string;
}

/** The three categories of bugs Kestrel */
export type FindingType = 
  /** flags—server_error (5xx)                               */ 'server_error' | 
  /** schema_drift (2xx response broke the OpenAPI contract) */ 'schema_drift' | 
  /** network_error (timeout/connection refused)             */ 'network_error';

/** A single bug report tying together what broke */
export interface Finding {
  /** The ID of the finding   */ id: string;
  /** The type of the finding */ type: FindingType;
  
  /** The endpoint of the corresponding finding */
  endpoint: {
    /** The method that was used on the endpoint */ method: HttpMethod;
    /** The path of the endpoint                 */ path: string;
  };
  
  /** The request to recreate                     */ request: ProbeRequest;
  /** The result to expect from the probe request */ result: ProbeResult;
  /** The message of the finding                  */ message: string;
  /** The violations in this report               */ violations?: SchemaViolation[];
  /** The number of attempts in this finding      */ attempts: number;
  /** Whether the found bug is confirmed          */ confirmed: boolean;
}

/** All settings for a single 'kestrel run' */
export interface RunConfig {
  /** The URL                          */ targetUrl: string;
  /** The spec path                    */ specPath: string;
  /** The auth header                  */ authHeader?: string;
  /** Amount of time allowed           */ timeoutMs?: number;
  /** The max requests per second      */ maxRps?: number;
  /** Max latency                      */ latencyThresholdMs?: number;
  /** The amount of retries allowed    */ flakeRetries?: number;
  /** Number of time between the tests */ flakeJitterMs?: number;
}

/** The final report returned by the runner to the CLI */
export interface RunSummary {
  /** Timestamp of when the run began                   */ startedAt: string;
  /** Timestamp of when the run ended                   */ finishedAt: string;
  /** Duration of the run                               */ durationMs: number;
  /** Number of unique route+method combinations        */ endpointsDiscovered: number;
  /** Total HTTP requests actually fired during the run */ probesSent: number;
  /** Total number of ignored 400s                      */ ignored4xx: number;
  /** How many initial failures failed                  */ flakesFiltered: number;
  /** If Kestrel halted early                           */ circuitBreakerTripped: boolean;
  /** The findings                                      */ findings: Finding[];
}
