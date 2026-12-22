import {
  ORDERED_SLOTS,
  ParsedDisruptionInput,
  ParserSource,
  Resource,
  SLOT_END_HOUR,
  SLOT_START_HOUR,
  TimeSlot,
} from '../../shared/types.js';

function normalizeHour(raw: number): number {
  if (raw === 1 || raw === 2 || raw === 3 || raw === 4) {
    return raw + 12; // College timetable 10 AM – 1 PM context: "1" means 13:00
  }
  return raw;
}

function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function matchResources(text: string, resources: Resource[]): Resource[] {
  const lower = text.toLowerCase();
  const matched: { resource: Resource; score: number }[] = [];

  for (const r of resources) {
    let bestAliasLen = 0;
    const candidates = [r.name.toLowerCase(), ...r.aliases.map((a) => a.toLowerCase())];
    for (const alias of candidates) {
      const pattern = new RegExp(`(?<![a-z0-9])${escapeRegex(alias)}(?![a-z0-9])`, 'i');
      if (pattern.test(lower) && alias.length > bestAliasLen) {
        bestAliasLen = alias.length;
      }
    }
    if (bestAliasLen > 0) {
      matched.push({ resource: r, score: bestAliasLen });
    }
  }

  return matched
    .sort((a, b) => b.score - a.score)
    .map((m) => m.resource);
}

function parseSlotsFromText(text: string): { slots: TimeSlot[]; scopeDescription: string } | null {
  const lower = text.toLowerCase().replace(/[–—]/g, '-');

  // Whole day / all periods / down today
  if (
    /\b(all\s*day|full\s*day|whole\s*day|entire\s*day|all\s*periods?|all\s*lectures?|all\s*slots?|today|down\s*today|out\s*of\s*order|not\s*working\s*today|unavailable\s*today|on\s*leave\s*today|absent\s*today)\b/.test(
      lower
    ) &&
    !/\b(after|post|from|before|until|till|between|\d{1,2}\s*-\s*\d{1,2}|\d{1,2}\s*to\s*\d{1,2}|at\s*\d{1,2})\b/.test(
      lower
    )
  ) {
    return { slots: [...ORDERED_SLOTS], scopeDescription: 'All day (10:00–13:00)' };
  }

  // Range: "from 11 to 1", "11-12", "between 10 and 12", "10:00 to 12:00"
  const rangeMatch = lower.match(
    /(?:between\s+|from\s+)?(\d{1,2})(?::00)?\s*(?:am|pm)?\s*(?:-|to|and|till|until)\s*(\d{1,2})(?::00)?\s*(?:am|pm)?/
  );
  if (rangeMatch) {
    const start = normalizeHour(parseInt(rangeMatch[1], 10));
    const end = normalizeHour(parseInt(rangeMatch[2], 10));
    if (start < end) {
      const slots = ORDERED_SLOTS.filter(
        (s) => SLOT_START_HOUR[s] >= start && SLOT_END_HOUR[s] <= end
      );
      if (slots.length > 0) {
        return { slots, scopeDescription: `${start}:00–${end}:00` };
      }
    }
  }

  // "after 11", "post 11", "from 11", "11 onwards", "11+"
  const afterMatch = lower.match(
    /\b(?:after|post|starting(?:\s+at)?|from|since)\s+(\d{1,2})(?::00)?\s*(?:am|pm)?(?:\s*onwards?)?\b|\b(\d{1,2})(?::00)?\s*(?:am|pm)?\s*onwards?\b/
  );
  if (afterMatch) {
    const rawHour = parseInt(afterMatch[1] ?? afterMatch[2], 10);
    const hour = normalizeHour(rawHour);
    const slots = ORDERED_SLOTS.filter((s) => SLOT_START_HOUR[s] >= hour);
    if (slots.length > 0) {
      return { slots, scopeDescription: `After ${hour}:00` };
    }
    return { slots: [], scopeDescription: `After ${hour}:00` };
  }

  // "before 12", "until 11", "till 12", "up to 11"
  const beforeMatch = lower.match(/\b(?:before|until|till|upto|up\s+to)\s+(\d{1,2})(?::00)?\s*(?:am|pm)?\b/);
  if (beforeMatch) {
    const hour = normalizeHour(parseInt(beforeMatch[1], 10));
    const slots = ORDERED_SLOTS.filter((s) => SLOT_END_HOUR[s] <= hour);
    if (slots.length > 0) {
      return { slots, scopeDescription: `Before ${hour}:00` };
    }
    return { slots: [], scopeDescription: `Before ${hour}:00` };
  }

  // Single hour mention: "at 11", "11 o'clock", "10am"
  const singleMatch = lower.match(/\b(?:at|for|in(?:\s+the)?)\s+(\d{1,2})(?::00)?\s*(?:am|pm)?\b|\b(\d{1,2})\s*(?:am|pm|o'clock)\b/);
  if (singleMatch) {
    const hour = normalizeHour(parseInt(singleMatch[1] ?? singleMatch[2], 10));
    const slots = ORDERED_SLOTS.filter((s) => SLOT_START_HOUR[s] === hour);
    if (slots.length > 0) {
      return { slots, scopeDescription: `${hour}:00–${hour + 1}:00` };
    }
  }

  // Implicit full-day phrasing for hardware/room failure like "Lab 2 PCs are down", "Room 302 under maintenance"
  if (
    /\b(pcs?\s+(?:are\s+)?down|broken|not\s+working|out\s+of\s+service|power\s+cut|maintenance|occupied|reserved|unavailable|down)\b/.test(
      lower
    ) &&
    !/\b(leave|absent|sick|busy|late)\b/.test(lower) &&
    !/\b(some|maybe|later|soon|sometime)\b/.test(lower)
  ) {
    // Only treat as whole day if explicitly mentions "today" or hardware down without ambiguity
    if (/\b(today|down|broken|power\s+cut|maintenance|out\s+of\s+service|not\s+working)\b/.test(lower)) {
      return { slots: [...ORDERED_SLOTS], scopeDescription: 'All day (10:00–13:00)' };
    }
  }

  // Generic "on leave" / "absent" WITH "today"
  if (/\btoday\b/.test(lower)) {
    return { slots: [...ORDERED_SLOTS], scopeDescription: 'All day (10:00–13:00)' };
  }

  // If sentence mentions a teacher/room and says "leave" / "absent" / "not coming" WITHOUT any time, ask!
  return null;
}

export function deterministicParseDisruption(
  rawText: string,
  resources: Resource[]
): ParsedDisruptionInput {
  const trimmed = rawText.trim();
  if (!trimmed || trimmed.length < 3) {
    return {
      understood: false,
      clarificationQuestion:
        'Please describe who or what is unavailable and from what time (e.g., "Patil sir is on leave after 11" or "Lab 2 PCs are down today").',
      parserSource: 'deterministic',
    };
  }

  const matchedResources = matchResources(trimmed, resources);

  if (matchedResources.length === 0) {
    const teacherList = resources
      .filter((r) => r.type === 'teacher')
      .map((r) => r.name)
      .join(', ');
    const roomList = resources
      .filter((r) => r.type === 'room')
      .map((r) => r.name)
      .join(', ');
    return {
      understood: false,
      clarificationQuestion: `I couldn't identify which teacher or room is affected. Known faculty: ${teacherList}. Known rooms/labs: ${roomList}. Please specify who or what is unavailable and for which time.`,
      parserSource: 'deterministic',
    };
  }

  if (matchedResources.length > 1) {
    // Check if they are just overlapping aliases (e.g., "Lab 2" vs something else)
    const uniqueIds = new Set(matchedResources.map((r) => r.id));
    if (uniqueIds.size > 1) {
      return {
        understood: false,
        clarificationQuestion: `Multiple resources were mentioned (${matchedResources
          .map((r) => r.name)
          .join(', ')}). Please submit one disruption at a time or clarify which one is unavailable.`,
        parserSource: 'deterministic',
      };
    }
  }

  const resource = matchedResources[0];
  const slotInfo = parseSlotsFromText(trimmed);

  if (!slotInfo) {
    return {
      understood: false,
      resourceId: resource.id,
      resourceName: resource.name,
      resourceType: resource.type,
      clarificationQuestion: `From what time is ${resource.name} unavailable? (For example: "after 11", "11–12", or "all day today")`,
      parserSource: 'deterministic',
    };
  }

  return {
    understood: true,
    resourceId: resource.id,
    resourceName: resource.name,
    resourceType: resource.type,
    affectedSlots: slotInfo.slots,
    scopeDescription: slotInfo.scopeDescription,
    parserSource: 'deterministic',
  };
}

interface LLMExtractionJSON {
  understood?: boolean;
  resourceId?: string | null;
  affectedSlots?: string[] | null;
  scopeDescription?: string | null;
  clarificationQuestion?: string | null;
}

function buildExtractionPrompt(rawText: string, resources: Resource[]): string {
  const resourceList = resources
    .map((r) => `- id: "${r.id}", name: "${r.name}", type: "${r.type}"${r.roomKind ? `, kind: "${r.roomKind}"` : ''}`)
    .join('\n');

  return `You are a strict timetable disruption parser for ClassRescue.
Today's discrete timetable slots are: "10-11" (10:00-11:00), "11-12" (11:00-12:00), "12-1" (12:00-13:00).
"after 11" or "post 11" means ["11-12", "12-1"].
"today" or "all day" or "PCs down today" means ["10-11", "11-12", "12-1"].
"12-1" means 12:00 to 13:00 (afternoon), NOT 1 AM.

Known resources:
${resourceList}

User message: "${rawText.replace(/"/g, '\\"')}"

Rules:
1. If the user does NOT clearly specify WHICH known resource is unavailable, OR if they do NOT specify a clear time scope (except obvious whole-day hardware failures like "Lab 2 PCs are down"), set "understood": false and ask a concise "clarificationQuestion".
2. Do NOT guess or invent a resource ID not in the list above.
3. Return ONLY valid JSON (no markdown fences) with exact keys:
{
  "understood": boolean,
  "resourceId": string | null,
  "affectedSlots": ("10-11" | "11-12" | "12-1")[] | null,
  "scopeDescription": string | null,
  "clarificationQuestion": string | null
}`;
}

function sanitizeLLMResult(
  json: LLMExtractionJSON,
  resources: Resource[],
  source: ParserSource
): ParsedDisruptionInput | null {
  if (typeof json.understood !== 'boolean') return null;
  if (!json.understood) {
    return {
      understood: false,
      clarificationQuestion:
        json.clarificationQuestion ||
        'Could you clarify which teacher or room is unavailable and from what time?',
      parserSource: source,
    };
  }
  const resource = resources.find((r) => r.id === json.resourceId);
  if (!resource || !Array.isArray(json.affectedSlots) || json.affectedSlots.length === 0) {
    return null;
  }
  const validSlots = json.affectedSlots.filter((s): s is TimeSlot =>
    ORDERED_SLOTS.includes(s as TimeSlot)
  );
  if (validSlots.length === 0) return null;

  return {
    understood: true,
    resourceId: resource.id,
    resourceName: resource.name,
    resourceType: resource.type,
    affectedSlots: [...new Set(validSlots)].sort(
      (a, b) => ORDERED_SLOTS.indexOf(a) - ORDERED_SLOTS.indexOf(b)
    ),
    scopeDescription: json.scopeDescription || validSlots.join(', '),
    parserSource: source,
  };
}

function getGeminiCandidateModels(): string[] {
  const custom = process.env.GEMINI_MODEL?.trim();
  const defaults = [
    'gemini-3.5-flash-lite',
    'gemini-3.1-flash-lite',
    'gemini-2.5-flash',
    'gemini-3.8-flash',
  ];
  return custom ? [custom, ...defaults.filter((m) => m !== custom)] : defaults;
}

async function tryGemini(rawText: string, resources: Resource[]): Promise<ParsedDisruptionInput | null> {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) return null;

  const prompt = buildExtractionPrompt(rawText, resources);
  for (const model of getGeminiCandidateModels()) {
    try {
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
          model
        )}:generateContent?key=${encodeURIComponent(apiKey)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            contents: [{ parts: [{ text: prompt }] }],
            generationConfig: { responseMimeType: 'application/json', temperature: 0 },
          }),
          signal: AbortSignal.timeout(7000),
        }
      );
      if (!res.ok) {
        continue;
      }
      const data = (await res.json()) as {
        candidates?: { content?: { parts?: { text?: string }[] } }[];
      };
      const text = data.candidates?.[0]?.content?.parts?.[0]?.text;
      if (!text) continue;
      const parsed = JSON.parse(text.replace(/```json|```/g, '').trim()) as LLMExtractionJSON;
      const sanitized = sanitizeLLMResult(parsed, resources, 'gemini');
      if (sanitized) return sanitized;
    } catch {
      continue;
    }
  }
  return null;
}

async function tryGroq(rawText: string, resources: Resource[]): Promise<ParsedDisruptionInput | null> {
  const apiKey = process.env.GROQ_API_KEY?.trim();
  if (!apiKey) return null;

  try {
    const prompt = buildExtractionPrompt(rawText, resources);
    const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model: 'llama-3.1-8b-instant',
        temperature: 0,
        response_format: { type: 'json_object' },
        messages: [{ role: 'user', content: prompt }],
      }),
      signal: AbortSignal.timeout(7000),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as {
      choices?: { message?: { content?: string } }[];
    };
    const text = data.choices?.[0]?.message?.content;
    if (!text) return null;
    const parsed = JSON.parse(text.replace(/```json|```/g, '').trim()) as LLMExtractionJSON;
    return sanitizeLLMResult(parsed, resources, 'groq');
  } catch {
    return null;
  }
}

export async function parseDisruptionMessage(
  rawText: string,
  resources: Resource[]
): Promise<ParsedDisruptionInput> {
  const fromGemini = await tryGemini(rawText, resources);
  if (fromGemini) return fromGemini;

  const fromGroq = await tryGroq(rawText, resources);
  if (fromGroq) return fromGroq;

  return deterministicParseDisruption(rawText, resources);
}
