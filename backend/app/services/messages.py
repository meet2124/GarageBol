"""Spoken/displayed messages in English, Hindi and Gujarati. Templates use str.format placeholders."""
from app.schemas.job import LocalizedText

_M: dict[str, tuple[str, str, str]] = {
    "confirm_question": ("Is this correct?", "क्या यह सही है?", "શું આ સાચું છે?"),
    "readback": (
        "{model}, number {number}. {items}. {question}",
        "{model}, नंबर {number}। {items}। {question}",
        "{model}, નંબર {number}. {items}. {question}",
    ),
    "generic_vehicle": ("Vehicle", "गाड़ी", "ગાડી"),
    "no_vehicle_number": (
        "I did not catch a vehicle number. Please say it again, or type it.",
        "मुझे गाड़ी का नंबर नहीं मिला। कृपया नंबर फिर से बोलिए या लिखिए।",
        "મને ગાડીનો નંબર મળ્યો નથી. કૃપા કરીને નંબર ફરી બોલો અથવા લખો.",
    ),
    "bad_registration": (
        "The number \"{raw}\" is not a valid registration number. Please say it again, letter by letter.",
        "\"{raw}\" सही रजिस्ट्रेशन नंबर नहीं लगता। कृपया अक्षर-अक्षर करके फिर बोलिए।",
        "\"{raw}\" સાચો રજિસ્ટ્રેશન નંબર લાગતો નથી. કૃપા કરીને અક્ષર-અક્ષર ફરી બોલો.",
    ),
    "no_items": (
        "I did not hear the problem or the work to be done. What should be repaired?",
        "मुझे समस्या या काम सुनाई नहीं दिया। क्या ठीक करना है?",
        "મને સમસ્યા કે કામ સંભળાયું નથી. શું રિપેર કરવાનું છે?",
    ),
    "unknown_model": (
        "Vehicle model not recognised. You can type it in the preview.",
        "गाड़ी का मॉडल पहचान नहीं आया। आप प्रीव्यू में लिख सकते हैं।",
        "ગાડીનું મોડેલ ઓળખાયું નથી. તમે પ્રિવ્યૂમાં લખી શકો છો.",
    ),
    "rejected": (
        "Okay, nothing is saved. What should I change?",
        "ठीक है, कुछ सेव नहीं हुआ। क्या बदलना है?",
        "બરાબર, કંઈ સેવ થયું નથી. શું બદલવાનું છે?",
    ),
    "unclear": (
        "I did not understand. Please say yes or no, or tell me what to change.",
        "मैं समझ नहीं पाया। कृपया हाँ या ना बोलिए, या बताइए क्या बदलना है।",
        "મને સમજાયું નહીં. કૃપા કરીને હા કે ના બોલો, અથવા શું બદલવું તે કહો.",
    ),
    "updated": ("Updated. {readback}", "अपडेट हो गया। {readback}", "અપડેટ થયું. {readback}"),
    "confirmed_saving": ("Thank you, saving.", "धन्यवाद, सेव कर रहा हूँ।", "આભાર, સેવ કરું છું."),
    "saved": (
        "Saved. Job {job_number} for {number}.",
        "सेव हो गया। जॉब {job_number}, गाड़ी {number}।",
        "સેવ થયું. જોબ {job_number}, ગાડી {number}.",
    ),
    "history_none": (
        "I have no earlier repair record for {number}.",
        "{number} का पहले का कोई रिपेयर रिकॉर्ड नहीं है।",
        "{number} નો અગાઉનો કોઈ રિપેર રેકોર્ડ નથી.",
    ),
    "history_last": (
        "Last time on {date}, {items}.",
        "पिछली बार {date} को, {items}।",
        "છેલ્લી વખત {date} ના રોજ, {items}.",
    ),
    "history_need_vehicle": (
        "Tell me the vehicle number so I can look up its history.",
        "पुराना रिकॉर्ड देखने के लिए गाड़ी का नंबर बताइए।",
        "જૂનો રેકોર્ડ જોવા માટે ગાડીનો નંબર કહો.",
    ),
    "and": (" and ", " और ", " અને "),
    "placement_front": ("front", "आगे का", "આગળનું"),
    "placement_rear": ("rear", "पीछे का", "પાછળનું"),
    "nothing_recorded": ("no work was recorded", "कोई काम दर्ज नहीं था", "કોઈ કામ નોંધાયું નહોતું"),
}
_LANGS = ("en", "hi", "gu")


def msg(key: str, **kw: str) -> LocalizedText:
    en, hi, gu = _M[key]
    return LocalizedText(en=en.format(**kw), hi=hi.format(**kw), gu=gu.format(**kw))


def raw(key: str, lang: str) -> str:
    return _M[key][_LANGS.index(lang)]
