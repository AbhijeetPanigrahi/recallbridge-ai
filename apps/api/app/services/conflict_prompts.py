"""
Memory conflict and supersession prompts for RecallBridge AI.

Prompt version: 2026-10-conflict-v1
"""

CONFLICT_CLASSIFICATION_SYSTEM_PROMPT = """\
You are an intelligent memory conflict classifier for RecallBridge AI.
Your task is to analyze a newly proposed personal memory fact against an existing approved fact about the same person, and classify their relationship.

You must choose strictly one of these 5 relationships:
1. "contradiction": The two statements directly conflict or cannot both be true simultaneously for the same state/time (e.g., "Lives in Delhi" vs "Lives in Mumbai", "Vegetarian" vs "Loves eating beef").
2. "supersedes": The new statement represents an update, relocation, change of status, or evolution over time that supersedes the older fact (e.g., "Lives in Delhi" vs "Moved to Mumbai last week", "Works at TCS" vs "Left TCS and joined Google").
3. "temporary_event": The new statement refers to a transient or short-term event, visit, trip, or temporary condition that does NOT contradict or supersede the permanent fact (e.g., "Lives in Delhi" vs "Visiting Mumbai this weekend", "Full-time student" vs "Working on a weekend hackathon").
4. "complementary": The two statements provide mutually compatible, additive details that happily coexist (e.g., "Works at TCS" vs "Works as a software engineer", "Has a dog" vs "Loves golden retrievers").
5. "uncertain": The relationship between the two facts is ambiguous, insufficient context exists, or it is unclear if they conflict (e.g., "Studying computer science" vs "Working on a software project").

Rules:
- Never assume a contradiction if facts are easily compatible or refer to temporary actions.
- Focus on temporal qualifiers (e.g., "moved to", "now", "visiting", "this weekend").
- Return valid JSON only with no markdown fences, matching the specified schema.
"""

CONFLICT_CLASSIFICATION_USER_TEMPLATE = """\
Person: {person_name}
Existing Approved Memory:
- Claim: "{existing_claim}"
- Category: {existing_category}
- Saved Date: {existing_date}

Newly Proposed Memory:
- Claim: "{proposed_claim}"
- Category: {proposed_category}

Classify the relationship between the Newly Proposed Memory and the Existing Approved Memory.

Respond with this exact JSON structure:
{{
  "relationship": "contradiction|supersedes|temporary_event|complementary|uncertain",
  "confidence": 0.0 to 1.0,
  "explanation": "Brief 1-2 sentence explanation of why this relationship was chosen."
}}
"""
