import {
  bridgeRequestEnvelopeSchema,
  createBridgeIo,
  createBridgeLineHandler,
  experimental_defineProviderBridge,
  initializeParamsSchema,
  PROVIDER_BRIDGE_PROTOCOL_VERSION,
  THREAD_DELTA_GRAMMAR_V3,
  type InitializeResult,
} from "@get-bb/plugin-sdk/provider-bridge";
import { experimental_acpProviderBridge as acp } from "@get-bb/plugin-sdk/provider-bridge/acp";

const io = createBridgeIo();
const handshake: InitializeResult = {
  ok: true,
  protocolVersion: PROVIDER_BRIDGE_PROTOCOL_VERSION,
  capabilities: {
    sessionRestore: false,
    threadArchive: false,
    threadRename: false,
    threadGoalClear: false,
    fork: "none",
    approvalEnforcedBy: "runtime",
    grammarVersions: [THREAD_DELTA_GRAMMAR_V3, THREAD_DELTA_GRAMMAR_V3],
    steerMode: "queue",
    skills: { configure: true },
    commands: { list: false },
    mcpServers: { http: false },
  },
};

export const experimental_providerBridge = experimental_defineProviderBridge({
  ...acp,
  handleLine: createBridgeLineHandler({
    handleParsedMessage(message) {
      const request = bridgeRequestEnvelopeSchema.safeParse(message);
      if (
        request.success &&
        request.data.method === "initialize" &&
        initializeParamsSchema.safeParse(request.data.params).success
      ) {
        io.sendResult(request.data.id, handshake);
        return;
      }
      acp.handleLine(JSON.stringify(message));
    },
  }),
});
