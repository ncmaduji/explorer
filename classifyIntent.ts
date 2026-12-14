import OpenAI from "openai";
import { BudgetStop, callModel, type InvestigationLease } from "./budget.ts";
import { createTrace, metricsFromError } from "./metrics/investigationTrace.ts";
import type { InvestigationMetrics } from "./metrics/investigationTrace.ts";

const model = "gpt-6.1-terra";

export type IntentCategory =
  | "feature_inventory"
  | "capability_check"
  | "feature_explanation";

export type ClassifiedIntent = {
  category: IntentCategory;
  question: string;
  dependsOn?: number;
};

export type IntentClassification = {
  originalQuestion: string;
  intents: ClassifiedIntent[];
  metrics: InvestigationMetrics;
};

export const classifierInstructions =
  "You classify a user's question. You do not answer it and you have no repository tools. Return one or more intents. Each intent has a category and a question that a later investigation can answer on its own. feature_inventory means the user wants a list of capabilities. Keep any scope that limits that list, such as a particular area of the product, and do not broaden it to the whole application. capability_check means the user wants to know whether they can do something. feature_explanation means the user wants to know how a feature works, how to use it, or what happens in a situation. Split a compound question into one intent per request. Two requests can share a category. Copy every constraint from the original question into the intent that it qualifies, and do not add a requirement the user did not state. The question on each intent must preserve the original meaning. dependsOn is the zero-based index of another intent in this list, or null. Set it only on a feature_explanation, and only when that explanation is about the same capability as a capability_check in this list. Different words for that same capability still count. The capability_check may appear before or after the explanation. A check about one capability and an explanation of another stay independent, even when both concern the same product area. Two capability checks are independent. An inventory does not depend on another intent, and an explanation of a different capability does not depend on an inventory. When you are unsure that both intents concern the same capability, use null.";

const intentSchema = {
  type: "object",
  properties: {
    category: {
      type: "string",
      enum: ["feature_inventory", "capability_check", "feature_explanation"],
    },
    question: { type: "string" },
    dependsOn: { type: ["integer", "null"] },
  },
  required: ["category", "question", "dependsOn"],
  additionalProperties: false,
};

const classificationSchema = {
  type: "object",
  properties: {
    intents: {
      type: "array",
      items: intentSchema,
      minItems: 1,
    },
  },
  required: ["intents"],
  additionalProperties: false,
};

// One structured-output call. The original question is stored by the application, not rewritten by the model.
export async function classifyIntent(
  question: string,
  client: OpenAI = new OpenAI(),
  lease?: InvestigationLease,
): Promise<IntentClassification> {
  const trace = createTrace("classification", question);
  lease?.bind(trace);
  try {
    const response = lease
      ? await callModel(lease, trace, (signal) =>
          client.responses.parse(
            {
              model,
              instructions: classifierInstructions,
              input: [{ role: "user", content: question }],
              text: {
                format: {
                  type: "json_schema",
                  name: "intent_classification",
                  strict: true,
                  schema: classificationSchema,
                },
              },
            },
            { signal },
          ),
        )
      : await client.responses.parse({
          model,
          instructions: classifierInstructions,
          input: [{ role: "user", content: question }],
          text: {
            format: {
              type: "json_schema",
              name: "intent_classification",
              strict: true,
              schema: classificationSchema,
            },
          },
        });
    if (!lease) trace.addResponse(response);

    if (response.output_parsed == null) {
      throw new Error("Classification returned no structured output");
    }

    const parsed = response.output_parsed as {
      intents: { category: IntentCategory; question: string; dependsOn: number | null }[];
    };
    if (parsed.intents.length === 0) {
      throw new Error("Classification returned no intents");
    }

    const intents = parsed.intents.map(toIntent);
    trace.setOutcomeDetail(`${intents.length} intents`);
    return {
      originalQuestion: question,
      intents,
      metrics: trace.finish("completed"),
    };
  } catch (error) {
    if (error instanceof BudgetStop) {
      trace.noteBudgetStop(error);
      trace.setOutcomeDetail(`${error.scope} ${error.limit}`);
      (error as BudgetStop & { investigationMetrics?: unknown }).investigationMetrics = trace.finish("budget_exhausted");
      throw error;
    }
    if (metricsFromError(error)) throw error;
    const failure = error instanceof Error ? error : new Error("Classification failed.");
    trace.setOutcomeDetail(failure.message);
    throw Object.assign(failure, { investigationMetrics: trace.finish("failed") });
  }
}

function toIntent(intent: {
  category: IntentCategory;
  question: string;
  dependsOn: number | null;
}): ClassifiedIntent {
  if (intent.dependsOn === null) {
    return { category: intent.category, question: intent.question };
  }
  return {
    category: intent.category,
    question: intent.question,
    dependsOn: intent.dependsOn,
  };
}
