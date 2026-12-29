"""Read-only Orethium devnet and testnet example. Python 3.10+ standard library."""
import http.client
import json
import os
import re
import sys
import time

MAX_RESPONSE = 4 * 1024 * 1024
PIN = r"[0-9a-f]{64}"
ADDRESS = r"OTH[A-Za-z2-7]{51}[AQaq][A-Za-z2-7]{6}"


def require(ok, message):
    if not ok:
        raise ValueError(message)


def matches(pattern, value):
    return isinstance(value, str) and re.fullmatch(pattern, value) is not None


def integer(value, low, high):
    return type(value) is int and low <= value <= high


def millis():
    return time.time_ns() // 1_000_000


class Orethium:
    """No keys, signing, redirects, discovery or portable verifier. Trust the local reader."""

    def __init__(self, genesis, network, port=19749):
        require(matches(PIN, genesis) and matches(PIN, network),
                "Supply the expected genesis and network as lowercase hex.")
        require(integer(port, 1, 65535), "Invalid reader port.")
        self._genesis = genesis
        self._network = network
        self._port = port

    def _get(self, path):
        # Direct loopback connection. HTTPConnection ignores environment proxies
        # and leaves redirects to the caller, which rejects every non-200 status.
        conn = http.client.HTTPConnection("127.0.0.1", self._port, timeout=5)
        try:
            conn.request("GET", "/api/" + path, headers={"Accept": "application/json"})
            response = conn.getresponse()
            require(response.status == 200, f"Reader returned HTTP {response.status}.")
            require(response.headers.get_content_type() == "application/json",
                    "Expected a JSON response.")
            data = response.read(MAX_RESPONSE + 1)
            require(len(data) <= MAX_RESPONSE, "Response too large.")
            result = json.loads(data.decode("utf-8"))
            require(isinstance(result, dict), "Malformed response.")
            return result
        finally:
            conn.close()

    def network(self):
        s = self._get("status")
        # Readers predating named profiles only supported the four-seat devnet.
        profile = s.get("profile", "devnet")
        seats, quorum = (7, 5) if profile == "testnet" else (4, 3)
        require(s.get("chainId") == "orethium-local-1" and s.get("format") == "OTH-NETWORK-1"
                and s.get("readOnly") is True and s.get("connected") is True
                and s.get("testnet") is True and s.get("publicLaunch") is False
                and profile in ("devnet", "testnet") and integer(s.get("validatorSuite"), 4, 4)
                and integer(s.get("validatorCount"), seats, seats) and integer(s.get("quorum"), quorum, quorum)
                and s.get("symbol") == "OTH" and s.get("decimals") == 6
                and s.get("network") == self._network and s.get("genesis") == self._genesis
                and matches(PIN, s.get("tip")) and integer(s.get("height"), 0, 2**53-1),
                "Wrong installation, disconnected reader or unsupported committee.")
        return s

    def _view(self, path):
        self.network()
        record = self._get(path)
        require(record.get("network") == self._network and matches(PIN, record.get("tip")),
                "View came from another network or has no tip.")
        return record

    def portfolio(self, address, offset=0):
        require(matches(ADDRESS, address) and integer(offset, 0, 2147483647),
                "Invalid address or offset.")
        data = self._view(f"portfolio/{address}?offset={offset}&limit=100")
        require(data.get("address") == address and data.get("native", {}).get("symbol") == "OTH"
                and data.get("tokens", {}).get("offset") == offset, "Portfolio mismatch.")
        return data

    def resolve(self, name):
        require(matches(r"[a-z][a-z0-9]{2,23}\.oth", name), "Use a lowercase .oth name.")
        data = self._view("names/" + name)
        require(data.get("name") == name and matches(ADDRESS, data.get("owner"))
                and matches(r"[0-9A-F]{64}", data.get("revision"))
                and integer(data.get("until"), millis()+1, 2**53-1), "Expired or invalid resolution.")
        return data

    def transaction(self, tx_id):
        require(matches(r"[0-9a-fA-F]{64}", tx_id), "Invalid transaction ID.")
        status = self.network()
        receipt = self._get("transaction/" + tx_id.upper())
        tx = receipt.get("tx", {})
        require(receipt.get("verified") is True
                and integer(receipt.get("votes"), status["quorum"], status["validatorCount"])
                and tx.get("id") == tx_id.upper() and tx.get("chainId") == "orethium-local-1"
                and tx.get("action", {}).get("network") == self._network
                and matches(PIN, receipt.get("blockHash")), "Receipt mismatch.")
        return receipt

    def payment_request(self, to, amount, reference, minutes=15):
        require(integer(amount, 1, 10**15) and integer(minutes, 1, 1440)
                and matches(r"[A-Za-z0-9_-]{4,48}", reference),
                "Use integer micro-OTH, a 4–48 character reference and 1–1440 minutes.")
        self.portfolio(to)  # Reader performs the chain's actual address checksum validation.
        return {"format": "OTH-PAY-1", "network": self._network, "to": to,
                "amount": amount, "reference": reference, "expiresAt": millis() + minutes*60000}


def main(argv):
    reader = Orethium(os.getenv("OTH_GENESIS"), os.getenv("OTH_NETWORK"),
                      int(os.getenv("OTH_READER_PORT", "19749")))
    match argv:
        case ["network"]:
            return reader.network()
        case ["portfolio", addr, *offset] if len(offset) <= 1:
            return reader.portfolio(addr, int(offset[0]) if offset else 0)
        case ["resolve", name]:
            return reader.resolve(name)
        case ["transaction", tx_id]:
            return reader.transaction(tx_id)
        case ["request", addr, amount, ref, minutes] if (
                matches(r"[1-9][0-9]{0,15}", amount) and matches(r"[1-9][0-9]{0,3}", minutes)):
            return reader.payment_request(addr, int(amount), ref, int(minutes))
        case _:
            raise ValueError("Expected network | portfolio ADDRESS [OFFSET] | resolve NAME | "
                             "transaction ID | request ADDRESS MICRO_OTH REFERENCE MINUTES")


if __name__ == "__main__":
    try:
        print(json.dumps(main(sys.argv[1:]), ensure_ascii=True, indent=2, allow_nan=False))
    except (ValueError, OSError, AttributeError, RecursionError, http.client.HTTPException) as exc:
        print(f"Orethium reader failed ({type(exc).__name__}). Check pins, local status and arguments.",
              file=sys.stderr)
        sys.exit(1)
