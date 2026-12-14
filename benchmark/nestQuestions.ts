// Questions for the NestJS repository at ~/Desktop/nest, revision f939ae87.
// Expected answers were read from that tree before any explorer run.
export const nestQuestions = [
  {
    id: "capability-get",
    kind: "capability_check",
    question:
      "Can a NestJS application declare an HTTP GET route handler using a method decorator?",
    expected:
      "Supported. packages/common/decorators/http/request-mapping.decorator.ts exports Get as createMappingDecorator(RequestMethod.GET). RequestMapping stores the path and method with Reflect.defineMetadata.",
  },
  {
    id: "capability-recovery",
    kind: "capability_check",
    question:
      "Does the NestJS framework itself provide a built-in password-reset or account-recovery flow for an application's end users?",
    expected:
      "Unsupported. A search of packages and sample finds password only as logger redaction of a property named password, not as an account-recovery feature.",
  },
  {
    id: "explanation-di",
    kind: "feature_explanation",
    question:
      "How does NestJS determine a class's constructor dependencies and supply them when it creates an instance?",
    expected:
      "packages/core/injector/injector.ts reflectConstructorParams reads PARAMTYPES_METADATA via Reflect.getMetadata, then resolveConstructorParams runs before instantiateClass.",
  },
  {
    id: "inventory-http",
    kind: "feature_inventory",
    question:
      "What HTTP method route-handler decorators does the @nestjs/common package provide?",
    expected:
      "At least Get, Post, Put, Delete, Patch, Options, Head, and All, each created by createMappingDecorator in packages/common/decorators/http/request-mapping.decorator.ts. Search and QueryMethod are also present.",
  },
  {
    id: "explanation-routing",
    kind: "feature_explanation",
    question:
      "How does a controller method become a registered HTTP route, starting from the route decorator and ending at the HTTP adapter?",
    expected:
      "The decorator in packages/common writes PATH_METADATA and METHOD_METADATA. packages/core/router/routes-resolver.ts walks modules and controllers. packages/core/router/router-explorer.ts reads the controller path and applyCallbackToRouter binds the handler on the HTTP server adapter.",
  },
] as const;
