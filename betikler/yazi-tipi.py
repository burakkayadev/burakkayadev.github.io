#!/usr/bin/env python3
"""Sitenin tek yazı tipi dosyasını üretir ve denetler: fonts/bricolage-site.woff2.

Kaynak: Bricolage Grotesque değişken TTF (SIL Open Font License 1.1, Reserved Font Name yok),
google/fonts deposunda sabit bir commit'ten indirilir ve SHA-256 ile doğrulanır. Lisans metni
depoda fonts/OFL.txt olarak durur.

Kipler:
  python betikler/yazi-tipi.py                 font dosyasını üretir (tek seferlik; çıktı depoya girer)
  python betikler/yazi-tipi.py --denetle [yol]  dosyayı denetler, sonucu JSON olarak yazar;
                                                kabul koşulu bozuksa çıkış kodu 1
  python betikler/yazi-tipi.py --yedek          yedek yazı tipi (Arial, Arial Bold, Roboto) için
                                                size-adjust / ascent-override değerlerini hesaplar;
                                                yerel sistem fontlarını okur, CI'da çalıştırılmaz

Gereken paketler: fonttools ve brotli (pip install fonttools==4.69.1 brotli==1.2.1).
"""

from __future__ import annotations

import argparse
import hashlib
import io
import json
import sys
import urllib.request
from pathlib import Path

from fontTools import subset
from fontTools.ttLib import TTFont
from fontTools.varLib import instancer

KOK = Path(__file__).resolve().parent.parent
CIKTI = KOK / "fonts" / "bricolage-site.woff2"
ONBELLEK = KOK / ".onbellek"

KAYNAK_COMMIT = "f2b2c93db528b83e98aba39a5d17ca0decd5ca63"
KAYNAK_URL = (
    "https://raw.githubusercontent.com/google/fonts/"
    f"{KAYNAK_COMMIT}/ofl/bricolagegrotesque/BricolageGrotesque%5Bopsz%2Cwdth%2Cwght%5D.ttf"
)
KAYNAK_SHA256 = "413e7357809ddd12fd80a96a8a396de0e401638d4acd3cb3e37532f0472ac682"
KAYNAK_DOSYA = ONBELLEK / "BricolageGrotesque-opsz-wdth-wght.ttf"

# Şartname bölüm 3: wdth 100 sabit, wght 400-800, opsz 14-96.
EKSENLER = {"wdth": 100, "wght": (400, 800), "opsz": (14, 96)}

# Şartname bölüm 3'teki OpenType özellikleri (alt kümeye istenenler). Kaynak fontta liga ve calt
# yok; lnum, ccmp, mark ve mkmk bu karakter kümesinde etkisiz kaldığı için alt kümede boş düşer.
OZELLIKLER = [
    "kern", "liga", "calt", "case", "tnum", "lnum", "locl",
    "ccmp", "mark", "mkmk", "pnum", "frac", "sups",
]

# Lider kararı L-3b (19.12.2026): dosyada bulunması gereken özellikler bu yedisidir (7/13). Kalan
# altısı yukarıdaki nedenlerle karşılanamaz ve kusur sayılmaz. --denetle eksik olanı hata sayar.
BEKLENEN_OZELLIKLER = ("case", "frac", "kern", "locl", "pnum", "sups", "tnum")

# Karakterler: Latin (ASCII), Latin-1, Türkçe ve genel noktalama. ₺, ↗ ve № bilerek dışarıda.
KARAKTERLER = (
    list(range(0x0020, 0x007F))
    + list(range(0x00A0, 0x0100))
    + [0x011E, 0x011F, 0x0130, 0x0131, 0x015E, 0x015F]
    + list(range(0x2000, 0x2070))
)

BUTCE_BAYT = 72_000  # şartname: tek dosya <= 72 KB (onluk KB; daha sıkı yorum)
TURKCE = "İıĞğŞşÇçÖöÜü"
YASAK = "₺↗№"


def _sha256(veri: bytes) -> str:
    return hashlib.sha256(veri).hexdigest()


def kaynak_fontu_getir() -> Path:
    """Kaynak TTF'yi önbellekten okur; yoksa sabit commit'ten indirir ve özetini doğrular."""
    if KAYNAK_DOSYA.exists() and _sha256(KAYNAK_DOSYA.read_bytes()) == KAYNAK_SHA256:
        return KAYNAK_DOSYA
    ONBELLEK.mkdir(exist_ok=True)
    with urllib.request.urlopen(KAYNAK_URL, timeout=60) as yanit:  # noqa: S310 (sabit https adresi)
        veri = yanit.read()
    ozet = _sha256(veri)
    if ozet != KAYNAK_SHA256:
        raise SystemExit(f"Kaynak font özeti tutmuyor: {ozet} (beklenen {KAYNAK_SHA256})")
    KAYNAK_DOSYA.write_bytes(veri)
    return KAYNAK_DOSYA


def uret() -> None:
    kaynak = kaynak_fontu_getir()
    # recalcTimestamp=False: head.modified kaynaktaki gibi kalır, aynı girdi aynı baytları verir.
    font = TTFont(kaynak, recalcTimestamp=False)

    secenek = subset.Options()
    secenek.layout_features = OZELLIKLER
    secenek.notdef_outline = True
    secenek.name_IDs = [0, 1, 2, 3, 4, 5, 6, 13, 14]  # telif ve lisans kayıtları korunur (OFL)
    secenek.name_languages = [0x409]
    alt = subset.Subsetter(secenek)
    alt.populate(unicodes=KARAKTERLER)
    alt.subset(font)

    # Önce alt küme, sonra örnekleme: tersi sırada fontTools 4.69 gvar'da anahtar hatası veriyor.
    font = instancer.instantiateVariableFont(font, EKSENLER)

    tampon = io.BytesIO()
    font.flavor = "woff2"
    font.save(tampon)
    veri = tampon.getvalue()
    CIKTI.parent.mkdir(exist_ok=True)
    CIKTI.write_bytes(veri)
    print(f"{CIKTI.relative_to(KOK).as_posix()}: {len(veri)} bayt, sha256 {_sha256(veri)}")


def denetle(yol: Path) -> int:
    veri = yol.read_bytes()
    font = TTFont(io.BytesIO(veri))
    cmap = font.getBestCmap()
    eksenler = [
        {"etiket": a.axisTag, "min": a.minValue, "varsayilan": a.defaultValue, "max": a.maxValue}
        for a in font["fvar"].axes
    ]
    eksen = {e["etiket"]: e for e in eksenler}
    ozellik = {
        tablo: sorted({k.FeatureTag for k in font[tablo].table.FeatureList.FeatureRecord})
        for tablo in ("GSUB", "GPOS")
        if tablo in font
    }
    hatalar = []
    if len(veri) > BUTCE_BAYT:
        hatalar.append(f"boyut {len(veri)} > {BUTCE_BAYT}")
    if font.flavor != "woff2":
        hatalar.append(f"biçim woff2 değil: {font.flavor}")
    # wdth 100'de sabitlenmiş olmalı: eksen fvar'da yok (örneklenmiş) ya da min=varsayılan=max=100.
    wdth = eksen.get("wdth")
    if wdth and not (wdth["min"] == wdth["varsayilan"] == wdth["max"] == 100):
        hatalar.append(f"wdth sabit değil: {wdth}")
    for etiket, (alt_sinir, ust_sinir) in (("wght", (400, 800)), ("opsz", (14, 96))):
        e = eksen.get(etiket)
        if not e or (e["min"], e["max"]) != (alt_sinir, ust_sinir):
            hatalar.append(f"{etiket} aralığı {alt_sinir}-{ust_sinir} değil: {e}")
    turkce = {c: ord(c) in cmap for c in TURKCE}
    yasak = {c: ord(c) in cmap for c in YASAK}
    hatalar += [f"cmap'te yok: {c}" for c, var in turkce.items() if not var]
    hatalar += [f"dosyada olmaması gereken karakter var: {c}" for c, var in yasak.items() if var]
    mevcut = {etiket for etiketler in ozellik.values() for etiket in etiketler}
    eksik_ozellik = [o for o in BEKLENEN_OZELLIKLER if o not in mevcut]
    if eksik_ozellik:
        hatalar.append(f"OpenType özelliği eksik (L-3b): {', '.join(eksik_ozellik)}")
    sonuc = {
        "dosya": yol.as_posix(),
        "bayt": len(veri),
        "sha256": _sha256(veri),
        "bicim": font.flavor,
        "eksenler": eksenler,
        "wdth": "örneklenmiş (100'de sabit, fvar'da yok)" if not wdth else wdth,
        "cmapSayisi": len(cmap),
        "turkce": turkce,
        "yasak": yasak,
        "ozellikler": ozellik,
        "beklenenOzellikler": list(BEKLENEN_OZELLIKLER),
        "cmap": sorted(cmap),
        "hatalar": hatalar,
    }
    print(json.dumps(sonuc, ensure_ascii=False))
    return 1 if hatalar else 0


# --- Yedek yazı tipi ölçüleri (--yedek) ---------------------------------------------------

ORNEK_METIN = (
    "Futbol menajerlik oyunu ve Windows araçları yapıyorum. Ben Burak. TOUCHLINE 27 tarayıcıda "
    "açılıyor; TekTıkla ve KolayKur Windows'ta tek indirmeyle çalışıyor. Kodu yapay zekâyla "
    "birlikte yazıyorum; tasarım, sınama ve yayın bende. I make a football management game and "
    "tools for Windows. I'm Burak. TOUCHLINE 27 runs in the browser; TekTıkla and KolayKur run on "
    "Windows from a single download. I write the code together with AI; design, testing and "
    "releases are on me."
)


def _ortalama_genislik(font: TTFont, metin: str) -> float:
    """Metindeki karakterlerin ortalama ilerleme genişliği (em cinsinden; çekişme yok sayılır)."""
    cmap = font.getBestCmap()
    hmtx = font["hmtx"]
    upm = font["head"].unitsPerEm
    toplam = 0
    for c in metin:
        ad = cmap.get(ord(c))
        if ad is None:
            raise SystemExit(f"Yedek ölçüm: '{c}' karakteri {font['name'].getDebugName(4)} içinde yok")
        toplam += hmtx[ad][0]
    return toplam / len(metin) / upm


def _bricolage_ornegi(konum: dict) -> TTFont:
    font = TTFont(io.BytesIO(CIKTI.read_bytes()))
    return instancer.instantiateVariableFont(font, konum)


def yedek(roboto: Path | None) -> None:
    """Başlangıç değerleri. temel.css'teki son değerler gerçek sayfada, H1 ve spot satır sayısı
    web fontuyla aynı kalacak biçimde tarayıcıda ayarlandı (17 genişlik x TR/EN)."""
    fontlar = Path("C:/Windows/Fonts")
    yedekler = {
        "Arial": (fontlar / "arial.ttf", {"wght": 400, "opsz": 18}),
        "Arial Bold": (fontlar / "arialbd.ttf", {"wght": 760, "opsz": 44}),
    }
    if roboto:
        yedekler["Roboto"] = (roboto, {"wght": 400, "opsz": 18})
        yedekler["Roboto Bold"] = (roboto, {"wght": 760, "opsz": 44})
    for ad, (yol, konum) in yedekler.items():
        y = TTFont(yol)
        if "fvar" in y:  # Roboto değişken: aynı kalınlığa örneklenir
            y = instancer.instantiateVariableFont(
                y, {"wght": 700 if "Bold" in ad else 400, "wdth": 100}
            )
        b = _bricolage_ornegi(konum)
        oran = _ortalama_genislik(b, ORNEK_METIN) / _ortalama_genislik(y, ORNEK_METIN)
        upm = b["head"].unitsPerEm
        hhea = b["hhea"]
        print(
            f"/* {ad} <- Bricolage {konum} */ size-adjust: {oran * 100:.2f}%; "
            f"ascent-override: {hhea.ascent / upm / oran * 100:.2f}%; "
            f"descent-override: {-hhea.descent / upm / oran * 100:.2f}%; "
            f"line-gap-override: {hhea.lineGap / upm / oran * 100:.2f}%;"
        )


def main() -> int:
    # Windows konsolu cp1254 olabilir (₺ yazılamaz); çıktı her ortamda UTF-8.
    sys.stdout.reconfigure(encoding="utf-8")
    ayr = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ayr.add_argument("--denetle", nargs="?", const=str(CIKTI), metavar="YOL")
    ayr.add_argument("--yedek", action="store_true")
    ayr.add_argument("--roboto", type=Path, help="--yedek için Roboto değişken TTF yolu")
    arg = ayr.parse_args()
    if arg.denetle:
        return denetle(Path(arg.denetle))
    if arg.yedek:
        yedek(arg.roboto)
        return 0
    uret()
    return 0


if __name__ == "__main__":
    sys.exit(main())
