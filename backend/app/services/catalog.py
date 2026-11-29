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
# Spoken digits in other forms. Nukta is stripped before lookup (see numbers.fold), so keys carry no nukta.
# Hinglish/Romanised Hindi + Gujarati words are included; ambiguous short words ("do", "ek") only count inside a plate run.
_EXTRA_DIGITS = {
    "0": "shunya sunya jeero ziro शून्य जीरो ज़ीरो ज़ीरो ज़ेरो ज़ीरो શૂન્ય ઝીરો ઝિરો",
    "1": "ek वन एक વન એક",
    "2": "do doh two टू दो ટુ બે",
    "3": "teen tin थ्री तीन થ્રી ત્રણ",
    "4": "char chaar चार फोर ફોર ચાર",
    "5": "paanch panch pach फाइव पांच पाँच ફાઇવ ફાઈવ પાંચ",
    "6": "chhe chhah cheh chhe six सिक्स छह छः छे सिक्स સિક્સ છ",
    "7": "saat सेवन सात સેવન સાત",
    "8": "aath ath आठ एट ऐट એટ આઠ",
    "9": "nau naw नौ नाइन નાઇન નવ",
}
_NUKTA = str.maketrans({"ज़": "ज", "क़": "क", "ख़": "ख", "ग़": "ग", "ड़": "ड", "ढ़": "ढ", "फ़": "फ", "य़": "य", "़": None})


def fold(token: str) -> str:
    """Lower-case and drop Devanagari nukta so ज़ीरो == जीरो."""
    return token.lower().translate(_NUKTA)


for _d, _words in _EXTRA_DIGITS.items():
    for _w in _words.split():
        DIGIT_WORDS.setdefault(fold(_w), _d)
# "double five" -> 55, "triple zero" -> 000
REPEAT_WORDS = {"double": 2, "dubble": 2, "डबल": 2, "ડબલ": 2, "triple": 3, "ट्रिपल": 3, "ટ્રિપલ": 3}
# Spelled-out Latin letter names that are rarely ordinary English words ("jee jay" -> GJ).
LATIN_LETTER_NAMES = {
    "ay": "A", "bee": "B", "dee": "D", "jee": "G", "aitch": "H", "jay": "J", "kay": "K",
    "ess": "S", "tee": "T", "vee": "V", "zed": "Z", "eff": "F",
}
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
    CatalogItem("brake_shoe", {"en": "Brake shoe", "hi": "ब्रेक शू", "gu": "બ્રેક શૂ"},
                _lat(r"brake\s*shoes?|break\s*shoes?") + r"|ब्रेक\s*शू|બ્રેક\s*શૂ", "part", None, "brake"),
    CatalogItem("gear_oil", {"en": "Gear oil", "hi": "गियर ऑयल", "gu": "ગિયર ઓઈલ"},
                _lat(r"gear\s*oil") + r"|गियर\s*(?:ऑयल|ओयल|ऑइल)|ગિયર\s*(?:ઓઈલ|ઓઇલ)", "part"),
    CatalogItem("oil_filter", {"en": "Oil filter", "hi": "ऑयल फिल्टर", "gu": "ઓઈલ ફિલ્ટર"},
                _lat(r"oil\s*filters?") + r"|(?:ऑयल|ओयल|ऑइल)\s*फिल्टर|(?:ઓઈલ|ઓઇલ)\s*ફિલ્ટર", "part"),
    CatalogItem("clutch_plate", {"en": "Clutch plate", "hi": "क्लच प्लेट", "gu": "ક્લચ પ્લેટ"},
                _lat(r"clutch\s*plates?") + r"|क्लच\s*प्लेट|ક્લચ\s*પ્લેટ", "part", None, "clutch"),
    CatalogItem("clutch_cable", {"en": "Clutch cable", "hi": "क्लच केबल", "gu": "ક્લચ કેબલ"},
                _lat(r"clutch\s*(?:cable|wire)") + r"|क्लच\s*(?:केबल|तार)|ક્લચ\s*કેબલ", "part", None, "clutch"),
    CatalogItem("accelerator_cable", {"en": "Accelerator cable", "hi": "एक्सीलरेटर केबल", "gu": "એક્સિલરેટર કેબલ"},
                _lat(r"(?:accelerator|accelerater|race)\s*(?:cable|wire)") + r"|एक्सी?लर?ेटर\s*केबल|એક્સિલરેટર\s*કેબલ", "part"),
    CatalogItem("chain_sprocket", {"en": "Chain sprocket", "hi": "चेन स्प्रॉकेट", "gu": "ચેન સ્પ્રોકેટ"},
                _lat(r"chain\s*sprockets?|sprockets?") + r"|स्प्रॉकेट|સ્પ્રોકેટ", "part"),
    CatalogItem("carburetor", {"en": "Carburetor", "hi": "कार्बोरेटर", "gu": "કાર્બ્યુરેટર"},
                _lat(r"carb(?:u|o)?r(?:e|a)?tt?(?:o|e)r|carburet(?:t)?or|carburator") + r"|कार्बोरेटर|कार्बुरेटर|કાર્બ્યુરેટર", "issue"),
    CatalogItem("injector", {"en": "Injector", "hi": "इंजेक्टर", "gu": "ઇન્જેક્ટર"},
                _lat(r"injectors?") + r"|इंजेक्टर|ઇન્જેક્ટર", "issue"),
    CatalogItem("wheel_alignment", {"en": "Wheel alignment", "hi": "व्हील अलाइनमेंट", "gu": "વ્હીલ એલાઇનમેન્ટ"},
                _lat(r"wheel\s*alignment|alignment") + r"|अलाइनमेंट|એલાઇનમેન્ટ", "issue"),
    CatalogItem("tyre_replacement", {"en": "Tyre replacement", "hi": "टायर बदलना", "gu": "ટાયર બદલવું"},
                _lat(r"(?:tyre|tire)\s*(?:change|replacement|replace)") + r"|टायर\s*(?:बदल|चेंज)|ટાયર\s*(?:બદલ|ચેન્જ)", "part"),
    CatalogItem("labour", {"en": "Labour charge", "hi": "मज़दूरी", "gu": "મજૂરી"},
                _lat(r"labou?r(?:\s*charges?)?") + r"|मजदूरी|मज़दूरी|लेबर|મજૂરી|લેબર", "labour", "labour"),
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
                _lat(r"chains?") + r"|चेन(?!्ज)|ચેન(?!્જ)", "issue"),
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
    "Access": ["access 125", "suzuki access", "access", "एक्सेस", "એક્સેસ"],
    "Classic": ["classic 350", "classic", "क्लासिक", "ક્લાસિક"],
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
