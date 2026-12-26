import { supabase } from "@/integrations/supabase/client";

type OptionalRpcError = {
  code?: string;
  details?: string;
  hint?: string;
  message: string;
};

type OptionalRpcResult = {
  data: unknown;
  error: OptionalRpcError | null;
};

type OptionalRpcClient = {
  rpc: (name: string, args: Record<string, unknown>) => PromiseLike<OptionalRpcResult>;
};

/** Calls RPCs introduced by optional SQL features not present in every deployment. */
export const callOptionalRpc = (name: string, args: Record<string, unknown>) =>
  (supabase as unknown as OptionalRpcClient).rpc(name, args);