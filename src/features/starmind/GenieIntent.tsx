import { createContext, useContext } from "react";

export type LittleGenieContext = {
  kind: "task";
  id: string;
};

export type LittleGeniePrompt = {
  id: string;
  prompt: string;
  context?: LittleGenieContext;
};

export type LittleGeniePromptInput = Omit<LittleGeniePrompt, "id">;

export type LittleGenieIntentApi = {
  available: boolean;
  prepare: (request: LittleGeniePromptInput) => boolean;
};

const supportedRoutes = new Set([
  "/",
  "/tasks",
  "/study",
  "/skills",
  "/plan",
  "/dreamscape",
  "/habits",
]);

export function canOpenLittleGenie(
  pathname: string,
  isSharedWeb: boolean,
  protectedMode: boolean,
) {
  return isSharedWeb && !protectedMode && supportedRoutes.has(pathname);
}

export const LittleGenieIntentContext = createContext<LittleGenieIntentApi>({
  available: false,
  prepare: () => false,
});

export function useLittleGenieIntent() {
  return useContext(LittleGenieIntentContext);
}

export function isAllowedLittleGeniePrompt(
  value: unknown,
): value is LittleGeniePromptInput {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const request = value as Record<string, unknown>;
  if (
    typeof request.prompt !== "string" ||
    !request.prompt.trim() ||
    request.prompt.length > 2_000
  )
    return false;
  if (Object.keys(request).some((key) => !["prompt", "context"].includes(key)))
    return false;
  if (request.context === undefined) return true;
  if (
    !request.context ||
    typeof request.context !== "object" ||
    Array.isArray(request.context)
  )
    return false;
  const context = request.context as Record<string, unknown>;
  return (
    Object.keys(context).length === 2 &&
    Object.keys(context).every((key) => ["kind", "id"].includes(key)) &&
    context.kind === "task" &&
    typeof context.id === "string" &&
    /^[A-Za-z0-9_-]{1,128}$/.test(context.id)
  );
}
