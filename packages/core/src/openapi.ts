import SwaggerParser from '@apidevtools/swagger-parser';
import type { OpenAPI, OpenAPIV3, OpenAPIV3_1 } from 'openapi-types';
import type {
  EndpointSpec,
  HttpMethod,
  JsonSchema,
  ParameterLocation,
  ParameterSpec,
} from './types.js';

type OpenApi3Document = OpenAPIV3.Document | OpenAPIV3_1.Document;
type PathItem = OpenAPIV3.PathItemObject | OpenAPIV3_1.PathItemObject;
type Operation = OpenAPIV3.OperationObject | OpenAPIV3_1.OperationObject;
type Parameter = OpenAPIV3.ParameterObject | OpenAPIV3_1.ParameterObject;
type RequestBody = OpenAPIV3.RequestBodyObject | OpenAPIV3_1.RequestBodyObject;
type ResponseObj = OpenAPIV3.ResponseObject | OpenAPIV3_1.ResponseObject;
type MediaTypeMap = Record<string, { schema?: unknown }>;

/** Defines a map for the possible HTTP methods */
const METHOD_MAP: Record<string, HttpMethod> = {
  get: 'GET',
  post: 'POST',
  put: 'PUT',
  patch: 'PATCH',
  delete: 'DELETE',
};

/** Define the valid parameter locations */
const VALID_PARAM_LOCATIONS = new Set<ParameterLocation>(['path', 'query', 'header']);

/** Check whether the doc is Open API 3 */
function isOpenApi3(doc: OpenAPI.Document): doc is OpenApi3Document {
  return 'openapi' in doc && typeof doc.openapi === 'string';
}

/** Decide whether value is a record */
function isObjectRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Get the JSON schema from the OpenAPI */
function extractJsonSchema(content?: MediaTypeMap): JsonSchema | undefined {
  // Return 'undefined' if there is no content passed in
  if (!content) {
    return undefined;
  }

  // Extract the content from 'application/json' and then
  // check if it is an object. Return it if it is.
  const exact = content['application/json'];
  if (exact && isObjectRecord(exact.schema)) {
    return exact.schema;
  }

  // Return the schema if the exact content itself is not 
  // containing the JSON schema
  for (const [mediaType, mediaObj] of Object.entries(content)) {
    if (mediaType.includes('json') && mediaObj && isObjectRecord(mediaObj.schema)) {
      return mediaObj.schema;
    }
  }

  return undefined;
}

/** 
 * Normalize the parameters into a usable format, 
 * ParameterSpec 
 */
function normalizeParameters(
  pathParams?: unknown[],
  opParams?: unknown[],
): ParameterSpec[] {
  // Create an empty map to hold all the parameters
  const merged = new Map<string, ParameterSpec>();

  // Loop through all of path params and op params
  for (const raw of [...(pathParams ?? []), ...(opParams ?? [])]) {
    // Continue if the entry is actually an object or not, 
    // and skip over it if not
    if (!isObjectRecord(raw)) {
      continue;
    }

    // Cast raw to Parameter
    const param = raw as unknown as Parameter;

    // If the parameter name is not a string or is not in 
    // one of the valid parameter locations, skip
    if (
      typeof param.name !== 'string' ||
      !VALID_PARAM_LOCATIONS.has(param.in as ParameterLocation)
    ) {
      continue;
    }

    // Cast location to a ParameterLocation
    const location = param.in as ParameterLocation;

    // Make a unique key made up of a location and the name 
    // of the parameter
    const key = `${location}:${param.name}`;

    // Push the key and Parameter spec into the parameter 
    // list
    merged.set(key, {
      name: param.name,
      in: location,
      required: location === 'path' ? true : Boolean(param.required),
      schema: isObjectRecord(param.schema) ? param.schema : undefined,
    });
  }

  // Return the values of the parameters
  return Array.from(merged.values());
}

/** Check if the endpoint requires authentication */
function resolveRequiresAuth(
  docSecurity?: OpenAPIV3.SecurityRequirementObject[],
  opSecurity?: OpenAPIV3.SecurityRequirementObject[],
): boolean {
  if (opSecurity !== undefined) {
    return opSecurity.length > 0;
  }
  if (docSecurity !== undefined) {
    return docSecurity.length > 0;
  }
  return false;
}

/** 
 * Builds a lookup map of status code to expected JSON 
 * Schema for a single endpoint 
 */
function extractResponseSchemas(
  responses?: Operation['responses'],
): Record<string, JsonSchema> {
  // Create an empty record for the endpoint and JSON schema
  const result: Record<string, JsonSchema> = {};
  
  // If there are no responses to check, return the empty 
  // record
  if (!responses) {
    return result;
  }

  // Loop through all the responses
  for (const [statusCode, rawResponse] of Object.entries(responses)) {
    // Check if the raw response is an object or not, and 
    // skip if it is not an object
    if (!isObjectRecord(rawResponse)) {
      continue;
    }

    // Cast response to a ResponseObj
    const response = rawResponse as unknown as ResponseObj;

    // Extract the response JSON schema from the OpenAPI
    const schema = extractJsonSchema(response.content as MediaTypeMap | undefined);

    // If such a schema exists, then add it to the record
    if (schema) {
      result[statusCode] = schema;
    }
  }

  return result;
}
/** 
 * Turns a raw spec file into the EndpointSpec[] array. Is 
 * async because SwaggerParser.dereference is async 
 */
export async function parseOpenApiSpec(specPath: string): Promise<EndpointSpec[]> {
  // Attempt to dereference the OpenAPI spec
  const dereferenced = await SwaggerParser.dereference(specPath);

  // Error out if the dereferencing failed or did not go 
  // through
  if (!isOpenApi3(dereferenced)) {
    throw new Error('Only OpenAPI 3.x specifications are supported');
  }

  // Define the endpoints and paths
  const endpoints: EndpointSpec[] = [];
  const paths = dereferenced.paths ?? {};

  // Loop through the routes in the Open API spec
  for (const [routePath, rawPathItem] of Object.entries(paths)) {
    // Check whether the record is an object, skip if it is 
    // not
    if (!isObjectRecord(rawPathItem)) {
      continue;
    }

    // Cast raw path item to PathItem
    const pathItem = rawPathItem as PathItem;

    // Loop through the entries
    for (const [methodKey, httpMethod] of Object.entries(METHOD_MAP)) {
      // Check if the raw operation exists and continue if 
      // it does not
      const rawOperation = (pathItem as Record<string, unknown>)[methodKey];
      if (!isObjectRecord(rawOperation)) {
        continue;
      }

      const operation = rawOperation as Operation;
      const requestBody = isObjectRecord(operation.requestBody)
        ? (operation.requestBody as unknown as RequestBody)
        : undefined;

      // Construct and push the EndpointSpec
      endpoints.push({
        method: httpMethod,
        path: routePath,
        summary: operation.summary,
        requiresAuth: resolveRequiresAuth(dereferenced.security, operation.security),
        parameters: normalizeParameters(pathItem.parameters, operation.parameters),
        requestBodySchema: extractJsonSchema(
          requestBody?.content as MediaTypeMap | undefined,
        ),
        responseSchemas: extractResponseSchemas(operation.responses),
      });
    }
  }

  return endpoints;
}
