export type Forecast = {
  source: string; issued: string | null; starts: string; ends: string;
  temperature: number | null; unit: string; wind: string; sky: string; daylight: boolean | null; precipitation: number | null;
};
