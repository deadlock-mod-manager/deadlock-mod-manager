import { OpenAPIHandler } from "@orpc/openapi/fetch";
import { OpenAPIReferencePlugin } from "@orpc/openapi/plugins";
import { ZodToJsonSchemaConverter } from "@orpc/zod/zod4";
import { appRouter } from "@/routers";
import { createHandlerOptions } from "./options";

const reference = new OpenAPIReferencePlugin({
  schemaConverters: [new ZodToJsonSchemaConverter()],
  specGenerateOptions: {
    servers: [
      { url: "https://api.deadlockmods.app/api" },
      { url: "http://localhost:9000/api" },
    ],
  },
});

export const apiHandler = new OpenAPIHandler(
  appRouter,
  createHandlerOptions("/api", reference),
);
