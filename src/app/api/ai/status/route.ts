import 'server-only';

import { requireUser } from '@/lib/auth';
import { getMistralStatus } from '@/services/mistralService';
import { getLocalAiStatus } from '@/services/localAiService';
import { isDemoModeEnabled } from '@/lib/demo';
import { ok, withApi } from '@/lib/api';

/**
 * GET /api/ai/status
 *
 * Tells the UI whether AI-assisted features are available right now, so screens
 * can show the "continue with manual review" state instead of offering an
 * action that cannot complete. Never exposes the API key — only whether it is
 * configured and which models are selected.
 */
export const GET = withApi(async () => {
  await requireUser();

  const mistral = getMistralStatus();
  const localAi = getLocalAiStatus();

  return ok({
    ...mistral,
    // The local engine counts as configured AI for the UI's availability gates.
    configured: mistral.configured || localAi.configured,
    localAi,
    demoMode: isDemoModeEnabled(),
  });
});

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
