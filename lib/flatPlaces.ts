/** Cities the three scraped sites cover, spelled the way their URLs expect; the city box suggests from these. */
export const CITIES = [
  "Bangalore", "Mumbai", "Navi Mumbai", "Thane", "Delhi", "Gurgaon", "Noida", "Greater Noida", "Ghaziabad", "Faridabad",
  "Pune", "Hyderabad", "Chennai", "Kolkata", "Ahmedabad", "Surat", "Vadodara", "Jaipur", "Lucknow", "Chandigarh",
  "Kochi", "Thiruvananthapuram", "Coimbatore", "Mysore", "Mangalore", "Indore", "Bhopal", "Nagpur", "Nashik",
  "Visakhapatnam", "Vijayawada", "Bhubaneswar", "Patna", "Ranchi", "Dehradun", "Kanpur", "Goa",
];

/** Up to six matches: names starting with the text first, then names containing it. Exact single match = nothing to offer. */
export function matchCities(text: string, list: string[] = CITIES): string[] {
  const t = text.trim().toLowerCase();
  if (!t) return [];
  const starts = list.filter((c) => c.toLowerCase().startsWith(t));
  const has = list.filter((c) => !starts.includes(c) && c.toLowerCase().includes(t));
  const all = [...starts, ...has].slice(0, 6);
  return all.length === 1 && all[0].toLowerCase() === t ? [] : all;
}
