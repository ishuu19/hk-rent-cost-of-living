// Hand-maintained reference tables. Coordinates are approximate campus/hub points (WGS84), good to ~300 m.
// TO VERIFY in Phase 4: check each point on a map; add campuses as needed.

// district -> RVD region (3), C&SD food-basket region (5), Police region (6, approximate mapping), DC code
export const CROSSWALK = [
  ['Central and Western', 'Hong Kong Island', 'Hong Kong Island', 'Hong Kong Island', 'A'],
  ['Wan Chai', 'Hong Kong Island', 'Hong Kong Island', 'Hong Kong Island', 'B'],
  ['Eastern', 'Hong Kong Island', 'Hong Kong Island', 'Hong Kong Island', 'C'],
  ['Southern', 'Hong Kong Island', 'Hong Kong Island', 'Hong Kong Island', 'D'],
  ['Yau Tsim Mong', 'Kowloon', 'Kowloon West', 'Kowloon West', 'E'],
  ['Sham Shui Po', 'Kowloon', 'Kowloon West', 'Kowloon West', 'F'],
  ['Kowloon City', 'Kowloon', 'Kowloon West', 'Kowloon West', 'G'],
  ['Wong Tai Sin', 'Kowloon', 'Kowloon East', 'Kowloon East', 'H'],
  ['Kwun Tong', 'Kowloon', 'Kowloon East', 'Kowloon East', 'J'],
  ['Kwai Tsing', 'New Territories', 'New Territories West', 'New Territories South', 'K'],
  ['Tsuen Wan', 'New Territories', 'New Territories West', 'New Territories South', 'L'],
  ['Tuen Mun', 'New Territories', 'New Territories West', 'New Territories North', 'M'],
  ['Yuen Long', 'New Territories', 'New Territories West', 'New Territories North', 'N'],
  ['North', 'New Territories', 'New Territories East', 'New Territories North', 'P'],
  ['Tai Po', 'New Territories', 'New Territories East', 'New Territories North', 'Q'],
  ['Sai Kung', 'New Territories', 'New Territories East', 'Kowloon East', 'R'],
  ['Sha Tin', 'New Territories', 'New Territories East', 'New Territories South', 'S'],
  ['Islands', 'New Territories', 'New Territories West', 'New Territories South', 'T'],
].map(([district, rvd_region, food_region, police_region, dc_code]) => ({ district, rvd_region, food_region, police_region, dc_code }));

export const HK_ISLAND = new Set(['Central and Western', 'Wan Chai', 'Eastern', 'Southern']);

export const SCHOOLS = [
  ['HKU', 'The University of Hong Kong', 'Pok Fu Lam', 22.2830, 114.1371],
  ['CUHK', 'The Chinese University of Hong Kong', 'Sha Tin', 22.4196, 114.2068],
  ['HKUST', 'The Hong Kong University of Science and Technology', 'Clear Water Bay', 22.3364, 114.2655],
  ['PolyU', 'The Hong Kong Polytechnic University', 'Hung Hom', 22.3045, 114.1798],
  ['CityU', 'City University of Hong Kong', 'Kowloon Tong', 22.3367, 114.1730],
  ['HKBU', 'Hong Kong Baptist University', 'Kowloon Tong', 22.3387, 114.1820],
  ['LingnanU', 'Lingnan University', 'Tuen Mun', 22.4110, 113.9800],
  ['EdUHK', 'The Education University of Hong Kong', 'Tai Po', 22.4676, 114.1946],
  ['HKMU', 'Hong Kong Metropolitan University', 'Ho Man Tin', 22.3165, 114.1806],
  ['HSUHK', 'The Hang Seng University of Hong Kong', 'Siu Lek Yuen', 22.3896, 114.2047],
  ['HKSYU', 'Hong Kong Shue Yan University', 'North Point', 22.2905, 114.2006],
  ['HKAPA', 'The Hong Kong Academy for Performing Arts', 'Wan Chai', 22.2802, 114.1694],
  ['VTC Tsing Yi', 'VTC / THEi Tsing Yi campus', 'Tsing Yi', 22.3428, 114.1033],
  ['HKCC (PolyU)', 'Hong Kong Community College', 'Hung Hom', 22.3062, 114.1830],
].map(([short, name, area, lat, lon]) => ({ short, name, area, lat, lon }));

export const WORK_HUBS = [
  ['Central (CBD)', 22.2819, 114.1580], ['Admiralty', 22.2793, 114.1652], ['Wan Chai', 22.2775, 114.1730],
  ['Causeway Bay', 22.2803, 114.1838], ['Quarry Bay / Taikoo', 22.2880, 114.2134], ['Sheung Wan', 22.2866, 114.1515],
  ['Cyberport', 22.2610, 114.1300], ['Wong Chuk Hang', 22.2481, 114.1680], ['Tsim Sha Tsui', 22.2976, 114.1722],
  ['Mong Kok', 22.3193, 114.1694], ['West Kowloon / Austin', 22.3045, 114.1660], ['Kowloon Bay', 22.3236, 114.2141],
  ['Kwun Tong', 22.3123, 114.2257], ['Kai Tak', 22.3300, 114.1990], ['Cheung Sha Wan', 22.3360, 114.1560],
  ['Kowloon Tong', 22.3370, 114.1760], ['Sha Tin', 22.3826, 114.1878], ['Science Park', 22.4255, 114.2100],
  ['Tsuen Wan', 22.3730, 114.1170], ['Kwai Chung', 22.3640, 114.1310], ['Tseung Kwan O', 22.3074, 114.2600],
  ['Tuen Mun', 22.3916, 113.9770], ['Yuen Long', 22.4445, 114.0222], ['Airport / Tung Chung', 22.3080, 113.9185],
  ['Tai Po', 22.4500, 114.1680], ['Sheung Shui', 22.5011, 114.1280],
].map(([name, lat, lon]) => ({ name, lat, lon }));
