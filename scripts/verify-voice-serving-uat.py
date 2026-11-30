"""Real service smoke using one cached public FLEURS clip per enabled language.

This checks decoding/contracts, not shopping-query quality, WER/CER, or model selection.
It does not change frozen evaluation artifacts or retain query audio.
"""
import json
from pathlib import Path
import tarfile
import time
import urllib.error
import urllib.request

from sahulat_voice.audio import validate_audio
from sahulat_voice.benchmark.audio import prepare_wav

root = Path(__file__).resolve().parents[1]
source = root / "ml-pipeline/.cache/voice/fleurs/70bb2e84b976b7e960aa89f1c648e09c59f894dd/data"
results = []
for language, corpus in [("en", "en_us"), ("ur", "ur_pk"), ("sd", "sd_in")]:
    started = time.perf_counter()
    try:
        row = (source / corpus / "test.tsv").read_text(encoding="utf-8").splitlines()[0].split("\t")
        filename = row[1]
        with tarfile.open(source / corpus / "audio/test.tar.gz", "r:gz") as archive:
            member = next(entry for entry in archive if Path(entry.name).name == filename)
            with archive.extractfile(member) as audio_file:
                raw = audio_file.read()
        # Decode container padding/metadata into the existing service's canonical WAV.
        audio = prepare_wav(raw, int(row[5])).wav
        validate_audio(audio)
        request = urllib.request.Request("http://127.0.0.1:8001/api/v1/transcriptions", data=audio,
                                         headers={"Content-Type": "audio/wav", "X-Voice-Language": language})
        with urllib.request.urlopen(request, timeout=180) as response:
            result = json.load(response)
        assert result["language"] == language and result["text"].strip()
        results.append({"language": language, "status": "PASS", "source": "Cached public FLEURS " + corpus,
                        "model": result["model"], "text": result["text"], "seconds": round(time.perf_counter() - started, 2)})
    except Exception as error:
        results.append({"language": language, "status": "FAIL", "reason": type(error).__name__ + ": " + str(error)[:200]})
    print(json.dumps({key: value for key, value in results[-1].items() if key != "text"}), flush=True)
    destination = root / "docs/uat/fashion-search/voice-service-smoke.json"
    destination.parent.mkdir(parents=True, exist_ok=True)
    destination.write_text(json.dumps({"method": "Real ASR service; cached public read speech, not fashion-query accuracy or independent evaluation.", "results": results}, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
raise SystemExit(any(item["status"] != "PASS" for item in results))
