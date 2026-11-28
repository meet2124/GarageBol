"""Static knowledge used by the deterministic extractor: repair catalog, vehicle models, plate rules."""
from dataclasses import dataclass

# Valid Indian RTO state/UT series codes. A plate whose first two letters are not here is rejected, never "fixed".
STATE_CODES = set(
    "AN AP AR AS BR CH CG DD DL DN GA GJ HP HR JH JK KA KL LA LD MH ML MN MP MZ NL OD OR PB PY RJ SK TN TG TR TS UK UP WB".split()
)

# Spoken letter names (Devanagari / Gujarati script) -> Latin letter, for reading plates dictated in Hindi/Gujarati.
LETTER_NAMES = {
    **{k: v for k, v in zip("ए बी सी डी ई एफ जी एच आई जे के एल एम एन ओ पी क्यू आर एस टी यू वी एक्स वाई जेड".split(), "ABCDEFGHIJKLMNOPQRSTUVXYZ")},
    "ऐ": "A", "डब्ल्यू": "W", "डबल्यू": "W", "ओ": "O",
    **{k: v for k, v in zip("એ બી સી ડી ઈ એફ જી એચ આઈ જે કે એલ એમ એન ઓ પી ક્યુ આર એસ ટી યુ વી એક્સ વાય ઝેડ".split(), "ABCDEFGHIJKLMNOPQRSTUVXYZ")},
    "ડબલ્યુ": "W", "ડબલ્યૂ": "W",
}
DIGIT_WORDS = {w: str(i) for i, w in enumerate("zero one two three four five six seven eight nine".split())}
SCRIPT_DIGITS = str.maketrans("०१२३४५६७८९૦૧૨૩૪૫૬૭૮૯", "01234567890123456789")

SPOKEN_DIGITS = {
    "en": "zero one two three four five six seven eight nine".split(),
    "hi": "शून्य एक दो तीन चार पाँच छह सात आठ नौ".split(),
    "gu": "શૂન્ય એક બે ત્રણ ચાર પાંચ છ સાત આઠ નવ".split(),
}


@dataclass(frozen=True)
class CatalogItem:
    key: str
    labels: dict  # en/hi/gu
    pattern: str  # regex (case-insensitive)
    kind: str  # issue | part
    price_key: str | None = None  # price-list entry used when kind == "part"
    family: str | None = None  # items in the same family can replace each other on correction


def _lat(words: str) -> str:
    return rf"(?<![a-z])(?:{words})(?![a-z])"


CATALOG: list[CatalogItem] = [  # order matters: more specific patterns first
    CatalogItem(
        "brake_pad", {"en": "Brake pad change", "hi": "ब्रेक पैड बदलना", "gu": "બ્રેક પેડ બદલવું"},
        _lat(r"brake\s*pads?|break\s*pads?|brek\s*pads?") + r"|ब्रेक\s*पैड|બ્રેક\s*પેડ", "part", "brake_pad", "brake",
    ),
    CatalogItem(
        "brake_problem", {"en": "Brake problem", "hi": "ब्रेक की समस्या", "gu": "બ્રેકની સમસ્યા"},
        _lat(r"brakes?|breaks?|brek") + r"|ब्रेक|બ્રેક", "issue", None, "brake",
    ),
    CatalogItem(
        "oil_change", {"en": "Oil change", "hi": "ऑयल बदलना", "gu": "ઓઈલ બદલવું"},
        _lat(r"oil|engine\s*oil") + r"|ऑयल|ओयल|ऑइल|ઓઈલ|ઓઇલ|तेल|તેલ", "part", "engine_oil",
    ),
    CatalogItem(
        "spark_plug", {"en": "Spark plug", "hi": "स्पार्क प्लग", "gu": "સ્પાર્ક પ્લગ"},
        _lat(r"spark\s*plugs?|plug") + r"|स्पार्क\s*प्लग|સ્પાર્ક\s*પ્લગ", "part", "spark_plug",
    ),
    CatalogItem(
        "air_filter", {"en": "Air filter", "hi": "एयर फिल्टर", "gu": "એર ફિલ્ટર"},
        _lat(r"air\s*filters?") + r"|एयर\s*फिल्टर|એર\s*ફિલ્ટર", "part", "air_filter",
    ),
    CatalogItem("chain", {"en": "Chain problem", "hi": "चेन की समस्या", "gu": "ચેનની સમસ્યા"},
                _lat(r"chains?") + r"|चेन|ચેન", "issue"),
    CatalogItem("tyre", {"en": "Tyre / puncture", "hi": "टायर / पंचर", "gu": "ટાયર / પંચર"},
                _lat(r"tyres?|tires?|puncture") + r"|टायर|पंचर|ટાયર|પંચર", "issue"),
    CatalogItem("battery", {"en": "Battery check", "hi": "बैटरी जांच", "gu": "બેટરી તપાસ"},
                _lat(r"batter(?:y|ies)") + r"|बैटरी|બેટરી", "issue"),
    CatalogItem("clutch", {"en": "Clutch problem", "hi": "क्लच की समस्या", "gu": "ક્લચની સમસ્યા"},
                _lat(r"clutch") + r"|क्लच|ક્લચ", "issue"),
    CatalogItem("headlight", {"en": "Headlight problem", "hi": "हेडलाइट की समस्या", "gu": "હેડલાઇટની સમસ્યા"},
                _lat(r"head\s*lights?|headlamp") + r"|हेडलाइट|હેડલાઇટ", "issue"),
    CatalogItem("general_service", {"en": "General service", "hi": "जनरल सर्विस", "gu": "જનરલ સર્વિસ"},
                _lat(r"general\s*service|full\s*service|servicing|service") + r"|सर्विस|સર્વિસ", "issue"),
]
CATALOG_BY_KEY = {c.key: c for c in CATALOG}

# canonical model name -> aliases (lower-case Latin, or script substrings)
VEHICLE_MODELS: dict[str, list[str]] = {
    "Activa": ["activa", "active", "एक्टिवा", "एक्टीवा", "એક્ટિવા"],
    "Splendor": ["splendor", "splender", "स्प्लेंडर", "स्पलेंडर", "સ્પ્લેન્ડર"],
    "HF Deluxe": ["hf deluxe", "hf dlx", "एचएफ डीलक्स", "એચએફ ડીલક્સ"],
    "Passion": ["passion", "पैशन", "પેશન"],
    "Pulsar": ["pulsar", "पल्सर", "પલ્સર"],
    "Apache": ["apache", "अपाचे", "અપાચે"],
    "Jupiter": ["jupiter", "ज्यूपिटर", "જ્યુપિટર"],
    "Access": ["access 125", "suzuki access", "एक्सेस", "એક્સેસ"],
    "Shine": ["shine", "शाइन", "શાઇન"],
    "Unicorn": ["unicorn", "यूनिकॉर्न", "યુનિકોર્ન"],
    "Dio": ["dio", "डियो", "ડીઓ"],
    "Bullet": ["bullet", "बुलेट", "બુલેટ"],
    "Platina": ["platina", "प्लैटिना", "પ્લેટિના"],
    "CT 100": ["ct 100", "ct100", "सीटी 100"],
    "Fascino": ["fascino", "फैसिनो"],
    "Maestro": ["maestro", "मेस्ट्रो"],
    "Glamour": ["glamour", "ग्लैमर"],
    "Hunter": ["hunter 350", "hunter", "हंटर"],
}

PLACEMENT_WORDS = {
    "front": r"aage|aagal|aagey|aagla|aagal\s*ka|front|आगे|आगल|આગળ|આગળનું",
    "rear": r"peeche|piche|pichhe|pichhla|pichla|pichhle|rear|back|पीछे|पिछला|पिछले|પાછળ|પાછળનું",
}
