export const getColorForScore = (score: number | null | undefined): string => {
  if (score === null || score === undefined) return "text-muted-foreground";
  if (score >= 80) return "text-green-400";
  if (score >= 60) return "text-yellow-400";
  return "text-destructive";
};

export const getBgColorForScore = (score: number | null | undefined): string => {
  if (score === null || score === undefined) return "bg-muted";
  if (score >= 80) return "bg-green-500/20";
  if (score >= 60) return "bg-yellow-500/20";
  return "bg-destructive/20";
};
