# -*- coding: utf-8 -*-
import json
from collections import defaultdict
from pathlib import Path

RAW = Path(__file__).resolve().parent

rows = [
    [
        "district_zh",
        "district_en",
        "jan_2025",
        "mar_2025",
        "may_2025",
        "jul_2025",
        "sep_2025",
        "nov_2025",
        "annual_avg_2025",
        "unit",
        "source",
        "source_url",
        "table",
    ],
    ["全港平均值", "Hong Kong Average", 70.0, 71.7, 72.9, 74.2, 75.7, 75.5, 73.3, "HKD", "Sing Tao Headline internal statistic", "https://www.stheadline.com/society/3527313/", "表二"],
    ["灣仔區", "Wan Chai", 84.5, 84.4, 83.3, 84.2, 90.9, 89.3, 86.1, "HKD", "Sing Tao Headline internal statistic", "https://www.stheadline.com/society/3527313/", "表二"],
    ["離島區", "Islands", 73.4, 83.2, 80.0, 85.1, 87.6, 88.0, 82.9, "HKD", "Sing Tao Headline internal statistic", "https://www.stheadline.com/society/3527313/", "表二"],
    ["九龍城區", "Kowloon City", 75.8, 77.2, 79.7, 81.0, 79.0, 81.3, 79.0, "HKD", "Sing Tao Headline internal statistic", "https://www.stheadline.com/society/3527313/", "表二"],
    ["南區", "Southern", 80.5, 80.1, 79.8, 78.4, 73.8, 79.1, 78.6, "HKD", "Sing Tao Headline internal statistic", "https://www.stheadline.com/society/3527313/", "表二"],
    ["中西區", "Central and Western", 78.3, 78.8, 76.5, 77.4, 79.7, 75.7, 77.7, "HKD", "Sing Tao Headline internal statistic", "https://www.stheadline.com/society/3527313/", "表二"],
    ["葵青區", "Kwai Tsing", 70.7, 77.5, 80.5, 76.4, 80.9, 74.8, 76.8, "HKD", "Sing Tao Headline internal statistic", "https://www.stheadline.com/society/3527313/", "表二"],
    ["東區", "Eastern", 72.8, 74.4, 72.3, 75.5, 82.5, 74.2, 75.3, "HKD", "Sing Tao Headline internal statistic", "https://www.stheadline.com/society/3527313/", "表二"],
    ["西貢區", "Sai Kung", 73.5, 72.5, 75.0, 72.5, 74.0, 74.2, 73.6, "HKD", "Sing Tao Headline internal statistic", "https://www.stheadline.com/society/3527313/", "表二"],
    ["元朗區", "Yuen Long", 69.6, 69.9, 73.0, 75.1, 74.6, 75.3, 72.9, "HKD", "Sing Tao Headline internal statistic", "https://www.stheadline.com/society/3527313/", "表二"],
    ["沙田區", "Sha Tin", 65.8, 70.0, 72.1, 77.5, 71.5, 76.6, 72.2, "HKD", "Sing Tao Headline internal statistic", "https://www.stheadline.com/society/3527313/", "表二"],
    ["北區", "North", 65.8, 65.4, 69.6, 74.1, 76.0, 76.8, 71.3, "HKD", "Sing Tao Headline internal statistic", "https://www.stheadline.com/society/3527313/", "表二"],
    ["觀塘區", "Kwun Tong", 69.2, 69.0, 71.8, 71.3, 71.5, 72.3, 70.9, "HKD", "Sing Tao Headline internal statistic", "https://www.stheadline.com/society/3527313/", "表二"],
    ["大埔區", "Tai Po", 63.9, 70.1, 72.1, 68.9, 72.6, 73.4, 70.2, "HKD", "Sing Tao Headline internal statistic", "https://www.stheadline.com/society/3527313/", "表二"],
    ["油尖旺區", "Yau Tsim Mong", 66.0, 68.2, 67.8, 72.2, 70.0, 74.0, 69.7, "HKD", "Sing Tao Headline internal statistic", "https://www.stheadline.com/society/3527313/", "表二"],
    ["屯門區", "Tuen Mun", 62.9, 63.8, 69.9, 67.8, 72.0, 70.4, 67.8, "HKD", "Sing Tao Headline internal statistic", "https://www.stheadline.com/society/3527313/", "表二"],
    ["荃灣區", "Tsuen Wan", 64.7, 62.1, 63.6, 72.0, 70.1, 66.9, 66.6, "HKD", "Sing Tao Headline internal statistic", "https://www.stheadline.com/society/3527313/", "表二"],
    ["黃大仙區", "Wong Tai Sin", 64.8, 64.7, 63.7, 63.2, 67.8, 67.8, 65.3, "HKD", "Sing Tao Headline internal statistic", "https://www.stheadline.com/society/3527313/", "表二"],
    ["深水埗區", "Sham Shui Po", 58.2, 59.8, 60.8, 62.7, 67.2, 67.8, 62.8, "HKD", "Sing Tao Headline internal statistic", "https://www.stheadline.com/society/3527313/", "表二"],
]
(RAW / "Food_Basket_By_District_full.json").write_text(json.dumps(rows, ensure_ascii=False), encoding="utf-8")

markets = [
    ["region", "district_en", "district_zh", "market_or_stall", "source", "source_url", "table"],
    ["Hong Kong Island", "Central and Western", "中西區", "Smithfield Market (士美非路街市)", "Sing Tao Headline", "https://www.stheadline.com/society/3527313/", "表一"],
    ["Hong Kong Island", "Central and Western", "中西區", "Peel Street Stalls (卑路乍街街檔)", "Sing Tao Headline", "https://www.stheadline.com/society/3527313/", "表一"],
    ["Hong Kong Island", "Central and Western", "中西區", "Centre Street Market Exterior Stalls (正街街市外街檔)", "Sing Tao Headline", "https://www.stheadline.com/society/3527313/", "表一"],
    ["Hong Kong Island", "Eastern", "東區", "Chai Wan Market (柴灣街市)", "Sing Tao Headline", "https://www.stheadline.com/society/3527313/", "表一"],
    ["Hong Kong Island", "Eastern", "東區", "Shau Kei Wan Kam Wa Street Stalls (筲箕灣金華街排檔)", "Sing Tao Headline", "https://www.stheadline.com/society/3527313/", "表一"],
    ["Hong Kong Island", "Eastern", "東區", "North Point Chun Yeung Street Market (北角春秧街街市)", "Sing Tao Headline", "https://www.stheadline.com/society/3527313/", "表一"],
    ["Hong Kong Island", "Southern", "南區", "Aberdeen Market (香港仔街市)", "Sing Tao Headline", "https://www.stheadline.com/society/3527313/", "表一"],
    ["Hong Kong Island", "Southern", "南區", "Aberdeen Market Exterior Stalls (香港仔街市外街檔)", "Sing Tao Headline", "https://www.stheadline.com/society/3527313/", "表一"],
    ["Hong Kong Island", "Southern", "南區", "Lei Tung Market (利東街市)", "Sing Tao Headline", "https://www.stheadline.com/society/3527313/", "表一"],
    ["Hong Kong Island", "Wan Chai", "灣仔區", "Wan Chai Market (灣仔街市)", "Sing Tao Headline", "https://www.stheadline.com/society/3527313/", "表一"],
    ["Hong Kong Island", "Wan Chai", "灣仔區", "Wan Chai Market Exterior Stalls (灣仔街市外街檔)", "Sing Tao Headline", "https://www.stheadline.com/society/3527313/", "表一"],
    ["Hong Kong Island", "Wan Chai", "灣仔區", "Bowrington Road Market Exterior Stalls (鵝頸橋街市外街檔)", "Sing Tao Headline", "https://www.stheadline.com/society/3527313/", "表一"],
    ["Kowloon East", "Wong Tai Sin", "黃大仙區", "Tai Cheng Street Market (大成街街市)", "Sing Tao Headline", "https://www.stheadline.com/society/3527313/", "表一"],
    ["Kowloon East", "Wong Tai Sin", "黃大仙區", "Ngan Fung Street Stalls (衍慶街街檔)", "Sing Tao Headline", "https://www.stheadline.com/society/3527313/", "表一"],
    ["Kowloon East", "Wong Tai Sin", "黃大仙區", "Sheung Fung Street Stalls (雙鳳街街檔)", "Sing Tao Headline", "https://www.stheadline.com/society/3527313/", "表一"],
    ["Kowloon East", "Kwun Tong", "觀塘區", "Shui Wo Street Market (瑞和街街市)", "Sing Tao Headline", "https://www.stheadline.com/society/3527313/", "表一"],
    ["Kowloon East", "Kwun Tong", "觀塘區", "Shui Wo Street Exterior Stalls (瑞和街市外街檔)", "Sing Tao Headline", "https://www.stheadline.com/society/3527313/", "表一"],
    ["Kowloon East", "Kwun Tong", "觀塘區", "Tsui Ping Estate Market (翠屏邨街市)", "Sing Tao Headline", "https://www.stheadline.com/society/3527313/", "表一"],
    ["Kowloon West", "Kowloon City", "九龍城區", "Kowloon City Market (九龍城街市)", "Sing Tao Headline", "https://www.stheadline.com/society/3527313/", "表一"],
    ["Kowloon West", "Kowloon City", "九龍城區", "Kowloon City Market Exterior Stalls (九龍城街市外街檔)", "Sing Tao Headline", "https://www.stheadline.com/society/3527313/", "表一"],
    ["Kowloon West", "Kowloon City", "九龍城區", "To Kwa Wan Pak Tai Street Stalls (土瓜灣北帝街街檔)", "Sing Tao Headline", "https://www.stheadline.com/society/3527313/", "表一"],
    ["Kowloon West", "Yau Tsim Mong", "油尖旺區", "Fa Yuen Street Market (花園街街市)", "Sing Tao Headline", "https://www.stheadline.com/society/3527313/", "表一"],
    ["Kowloon West", "Yau Tsim Mong", "油尖旺區", "Cheung Wang Road Stalls (長旺道街檔)", "Sing Tao Headline", "https://www.stheadline.com/society/3527313/", "表一"],
    ["Kowloon West", "Yau Tsim Mong", "油尖旺區", "Canton Road Stalls (廣東道街檔)", "Sing Tao Headline", "https://www.stheadline.com/society/3527313/", "表一"],
    ["Kowloon West", "Sham Shui Po", "深水埗區", "Pei Ho Street Market (北河街街市)", "Sing Tao Headline", "https://www.stheadline.com/society/3527313/", "表一"],
    ["Kowloon West", "Sham Shui Po", "深水埗區", "Pei Ho Street Exterior Stalls (北河街街市外街檔)", "Sing Tao Headline", "https://www.stheadline.com/society/3527313/", "表一"],
    ["Kowloon West", "Sham Shui Po", "深水埗區", "Po On Road Market Exterior Stalls (保安道街市外街檔)", "Sing Tao Headline", "https://www.stheadline.com/society/3527313/", "表一"],
    ["New Territories East", "North", "北區", "Shek Wu Hui Market (石湖墟街市)", "Sing Tao Headline", "https://www.stheadline.com/society/3527313/", "表一"],
    ["New Territories East", "North", "北區", "Sheung Shui Lung Fung Garden Stalls (上水龍豐花園排檔)", "Sing Tao Headline", "https://www.stheadline.com/society/3527313/", "表一"],
    ["New Territories East", "North", "北區", "Luen Wo Hui Market (聯和墟街市)", "Sing Tao Headline", "https://www.stheadline.com/society/3527313/", "表一"],
    ["New Territories East", "Tai Po", "大埔區", "Tai Wo Market (太和街市)", "Sing Tao Headline", "https://www.stheadline.com/society/3527313/", "表一"],
    ["New Territories East", "Tai Po", "大埔區", "Tai Yuen Estate Stalls (大元邨排檔)", "Sing Tao Headline", "https://www.stheadline.com/society/3527313/", "表一"],
    ["New Territories East", "Tai Po", "大埔區", "Tai Po Hui Stalls (大埔墟排檔)", "Sing Tao Headline", "https://www.stheadline.com/society/3527313/", "表一"],
    ["New Territories East", "Sha Tin", "沙田區", "Sha Tin Market (沙田街市)", "Sing Tao Headline", "https://www.stheadline.com/society/3527313/", "表一"],
    ["New Territories East", "Sha Tin", "沙田區", "Tai Wai Kam Shing Garden Stalls (大圍金禧花園排檔)", "Sing Tao Headline", "https://www.stheadline.com/society/3527313/", "表一"],
    ["New Territories East", "Sha Tin", "沙田區", "Shek Mun Market/Stalls (石門街檔)", "Sing Tao Headline", "https://www.stheadline.com/society/3527313/", "表一"],
    ["New Territories East", "Sai Kung", "西貢區", "Hau Tak Shopping Centre Market (厚德廣場街市)", "Sing Tao Headline", "https://www.stheadline.com/society/3527313/", "表一"],
    ["New Territories East", "Sai Kung", "西貢區", "Fu Hong Garden Stalls (富康花園街檔)", "Sing Tao Headline", "https://www.stheadline.com/society/3527313/", "表一"],
    ["New Territories East", "Sai Kung", "西貢區", "Choi Ming Estate Market (彩明邨街市)", "Sing Tao Headline", "https://www.stheadline.com/society/3527313/", "表一"],
    ["New Territories West", "Yuen Long", "元朗區", "Tai Kiu Market (大橋街市)", "Sing Tao Headline", "https://www.stheadline.com/society/3527313/", "表一"],
    ["New Territories West", "Yuen Long", "元朗區", "Long Ping Stalls (朗屏街檔)", "Sing Tao Headline", "https://www.stheadline.com/society/3527313/", "表一"],
    ["New Territories West", "Yuen Long", "元朗區", "Stalls near Kingswood Richly Plaza Tin Shui Wai (嘉湖新北江商場附近街檔)", "Sing Tao Headline", "https://www.stheadline.com/society/3527313/", "表一"],
    ["New Territories West", "Tuen Mun", "屯門區", "San Hui Market (新墟街市)", "Sing Tao Headline", "https://www.stheadline.com/society/3527313/", "表一"],
    ["New Territories West", "Tuen Mun", "屯門區", "San Hui Market Exterior Stalls (新墟街市外街檔)", "Sing Tao Headline", "https://www.stheadline.com/society/3527313/", "表一"],
    ["New Territories West", "Tuen Mun", "屯門區", "Prime View Garden Stalls (置樂花園排檔)", "Sing Tao Headline", "https://www.stheadline.com/society/3527313/", "表一"],
    ["New Territories West", "Tsuen Wan", "荃灣區", "Yeung Uk Road Market (楊屋道街市)", "Sing Tao Headline", "https://www.stheadline.com/society/3527313/", "表一"],
    ["New Territories West", "Tsuen Wan", "荃灣區", "Yeung Uk Road Stalls (楊屋道排檔)", "Sing Tao Headline", "https://www.stheadline.com/society/3527313/", "表一"],
    ["New Territories West", "Tsuen Wan", "荃灣區", "Tsuen Wan Market Exterior Stalls (荃灣街市外街檔)", "Sing Tao Headline", "https://www.stheadline.com/society/3527313/", "表一"],
    ["New Territories West", "Kwai Tsing", "葵青區", "Tsing Yi Market (青衣街市)", "Sing Tao Headline", "https://www.stheadline.com/society/3527313/", "表一"],
    ["New Territories West", "Kwai Tsing", "葵青區", "Shek Yam Market (石籬街市)", "Sing Tao Headline", "https://www.stheadline.com/society/3527313/", "表一"],
    ["New Territories West", "Kwai Tsing", "葵青區", "Shing Fong Street Area Stalls (盛芳街一帶街檔)", "Sing Tao Headline", "https://www.stheadline.com/society/3527313/", "表一"],
    ["New Territories West", "Islands", "離島區", "Yat Tung Market (逸東街市)", "Sing Tao Headline", "https://www.stheadline.com/society/3527313/", "表一"],
    ["New Territories West", "Islands", "離島區", "Fu Tung Market (富東街市)", "Sing Tao Headline", "https://www.stheadline.com/society/3527313/", "表一"],
]
(RAW / "Food_Basket_Markets_Visited.json").write_text(json.dumps(markets, ensure_ascii=False), encoding="utf-8")

# Education index from C&SD 110-06812 + 110-06813 (latest year, both sexes / age total)
sec = json.load(open(RAW / "Education_SecondaryPlus_By_District.json", encoding="utf-8"))
att = json.load(open(RAW / "Education_Attainment_By_District.json", encoding="utf-8"))
# header: source_table,period,DC,DCDesc,AGE,AGEDesc,figure,...
latest_sec = max(str(r[1]) for r in sec[1:])
latest_att = max(str(r[1]) for r in att[1:])
print("latest_sec", latest_sec, "latest_att", latest_att)

sec_overall = {}
for r in sec[1:]:
    if str(r[1]) != latest_sec:
        continue
    # AGE code empty = overall
    if r[4] in ("", None) and r[3]:
        sec_overall[r[3]] = {"code": r[2], "pct": r[6]}

att_by = defaultdict(dict)
codes = {}
for r in att[1:]:
    if str(r[1]) != latest_att:
        continue
    dist = r[3]
    codes[dist] = r[2]
    att_by[dist][r[5]] = r[8]

print("sample att keys", next(iter(att_by.values())).keys() if att_by else None)

idx = [
    [
        "year_secondary_plus",
        "year_attainment",
        "district_code",
        "district",
        "pct_secondary_and_above",
        "pop_15plus_000",
        "primary_and_below_000",
        "lower_secondary_000",
        "upper_secondary_000",
        "post_secondary_non_degree_000",
        "degree_000",
        "pct_degree",
        "source",
        "source_url",
    ]
]
for dist in sorted(att_by.keys()):
    ed = att_by[dist]
    total = ed.get("Total") or ed.get("")
    # try common EDUDesc labels
    primary = ed.get("Primary and below")
    lower = ed.get("Lower secondary")
    upper = ed.get("Upper secondary")
    nondeg = ed.get("Post-secondary - non-degree") or ed.get("Post-secondary non-degree")
    degree = ed.get("Degree") or ed.get("Post-secondary - degree")
    pct_deg = round(100.0 * float(degree) / float(total), 1) if total and degree not in (None, "") else ""
    pct_sec = sec_overall.get(dist, {}).get("pct", "")
    idx.append(
        [
            latest_sec,
            latest_att,
            codes.get(dist, ""),
            dist,
            pct_sec,
            total,
            primary,
            lower,
            upper,
            nondeg,
            degree,
            pct_deg,
            "C&SD tables 110-06813 + 110-06812",
            "https://www.censtatd.gov.hk/en/web_table.html?id=110-06813",
        ]
    )

(RAW / "Education_Index_By_District.json").write_text(json.dumps(idx, ensure_ascii=False), encoding="utf-8")
print("food", len(rows) - 1, "markets", len(markets) - 1, "edu_index", len(idx) - 1)

# chunk helpers for large sheets (<=9000 cells)
def chunk_write_payloads(path, out_prefix, max_cells=9000):
    data = json.load(open(path, encoding="utf-8"))
    header, body = data[0], data[1:]
    ncols = len(header)
    max_rows = max(1, (max_cells // ncols) - 1)
    chunks = []
    for i in range(0, len(body), max_rows):
        part = [header] + body[i : i + max_rows] if i == 0 else body[i : i + max_rows]
        # first chunk includes header; later chunks are append-only without repeating header in file name meta
        fp = RAW / f"{out_prefix}_chunk{i // max_rows}.json"
        if i == 0:
            json.dump([header] + body[i : i + max_rows], open(fp, "w", encoding="utf-8"), ensure_ascii=False)
        else:
            json.dump(body[i : i + max_rows], open(fp, "w", encoding="utf-8"), ensure_ascii=False)
        chunks.append((str(fp), len(part) if i else 1 + len(body[i : i + max_rows])))
    print(out_prefix, "chunks", len(chunks), chunks[:3], "...")
    return chunks

chunk_write_payloads(RAW / "Education_SecondaryPlus_By_District.json", "EduSec")
chunk_write_payloads(RAW / "Education_Attainment_By_District.json", "EduAtt")
chunk_write_payloads(RAW / "Housing_Tenure_By_District.json", "Tenure")
chunk_write_payloads(RAW / "Household_Income_Size_By_District.json", "HHInc")
