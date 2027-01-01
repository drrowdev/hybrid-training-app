export const EXPERIENCE_LABEL = {
  beginner_lt_6m: "Beginner",
  novice_6m_2y: "Novice",
  intermediate_2y_5y: "Intermediate",
  advanced_5y_10y: "Advanced",
  highly_advanced_10y_plus: "Highly advanced",
};

export function asTrainingExperience(value: unknown) {
  return (Object.keys(EXPERIENCE_LABEL) as (keyof typeof EXPERIENCE_LABEL)[]).find(key => key === value) ?? "";
}
