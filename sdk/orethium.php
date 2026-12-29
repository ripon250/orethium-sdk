<?php
declare(strict_types=1);

// Local read-only client, 64-bit PHP 8.2+. No keys or signature handling.
final class OrethiumReader
{
    private const PIN = '/\A[0-9a-f]{64}\z/';
    private const ADDRESS = '/\AOTH[A-Za-z2-7]{51}[AQaq][A-Za-z2-7]{6}\z/';
    private const LIMIT = 4194304;

    public function __construct(
        private readonly string $genesis,
        private readonly string $network,
        private readonly int $port = 19749
    ) {
        self::check(PHP_INT_SIZE >= 8 && self::matches(self::PIN, $genesis)
            && self::matches(self::PIN, $network) && $port > 0 && $port <= 65535,
            'Expected 64-bit PHP, two lowercase pins and a valid reader port.');
    }

    private static function matches(string $pattern, mixed $value): bool
    {
        return is_string($value) && preg_match($pattern, $value) === 1;
    }

    private static function check(bool $ok, string $message): void
    {
        if (!$ok) {
            throw new RuntimeException($message);
        }
    }

    private static function millis(): int
    {
        return (int) floor(microtime(true) * 1000);
    }

    private function get(string $path): array
    {
        $context = stream_context_create(['http' => [
            'method' => 'GET', 'timeout' => 5.0, 'follow_location' => 0,
            'max_redirects' => 0, 'ignore_errors' => true,
            'header' => "Accept: application/json\r\nConnection: close\r\n",
        ]]);
        $stream = @fopen("http://127.0.0.1:{$this->port}/api/{$path}", 'rb', false, $context);
        self::check(is_resource($stream), 'Could not open local reader.');
        try {
            $headers = stream_get_meta_data($stream)['wrapper_data'] ?? [];
            self::check(self::matches('/\AHTTP\/1\.[01] 200\b/', $headers[0] ?? null)
                && count(preg_grep('/\AContent-Type:\s*application\/json(?:\s*;|\z)/i', $headers)) === 1,
                'Expected a successful JSON response.');
            $raw = stream_get_contents($stream, self::LIMIT + 1);
            self::check(is_string($raw) && strlen($raw) <= self::LIMIT
                && !stream_get_meta_data($stream)['timed_out'], 'Response too large or timed out.');
            $data = json_decode($raw, true, 64, JSON_THROW_ON_ERROR);
            self::check(is_array($data) && !array_is_list($data), 'Invalid response.');
            return $data;
        } finally {
            fclose($stream);
        }
    }

    public function network(): array
    {
        $s = $this->get('status');
        // Only the original four-seat devnet may omit the profile field.
        $profile = array_key_exists('profile', $s) ? $s['profile'] : 'devnet';
        [$seats, $quorum] = match ($profile) {
            'devnet' => [4, 3],
            'testnet' => [7, 5],
            default => throw new RuntimeException('Unsupported network profile.'),
        };
        $expected = [
            'format'=>'OTH-NETWORK-1', 'chainId'=>'orethium-local-1', 'connected'=>true,
            'readOnly'=>true, 'testnet'=>true, 'publicLaunch'=>false, 'validatorSuite'=>4,
            'validatorCount'=>$seats, 'quorum'=>$quorum, 'symbol'=>'OTH', 'decimals'=>6,
            'network'=>$this->network, 'genesis'=>$this->genesis,
        ];
        foreach ($expected as $name => $value) {
            self::check(($s[$name] ?? null) === $value,
                'Wrong installation, disconnected reader or unsupported committee.');
        }
        self::check(self::matches(self::PIN, $s['tip'] ?? null)
            && is_int($s['height'] ?? null) && $s['height'] >= 0, 'Invalid tip.');
        return $s;
    }

    private function view(string $path): array
    {
        $this->network();
        $data = $this->get($path);
        self::check(($data['network'] ?? null) === $this->network
            && self::matches(self::PIN, $data['tip'] ?? null), 'Wrong network or missing tip.');
        return $data;
    }

    public function portfolio(string $address, int $offset = 0): array
    {
        self::check(self::matches(self::ADDRESS, $address) && $offset >= 0 && $offset <= 2147483647,
            'Invalid address or offset.');
        $data = $this->view("portfolio/{$address}?offset={$offset}&limit=100");
        self::check(($data['address'] ?? null) === $address
            && ($data['native']['symbol'] ?? null) === 'OTH'
            && ($data['tokens']['offset'] ?? null) === $offset, 'Portfolio mismatch.');
        return $data;
    }

    public function resolve(string $name): array
    {
        self::check(self::matches('/\A[a-z][a-z0-9]{2,23}\.oth\z/', $name), 'Invalid .oth name.');
        $data = $this->view('names/'.$name);
        self::check(($data['name'] ?? null) === $name && self::matches(self::ADDRESS, $data['owner'] ?? null)
            && self::matches('/\A[0-9A-F]{64}\z/', $data['revision'] ?? null)
            && is_int($data['until'] ?? null) && $data['until'] > self::millis(), 'Invalid or expired name.');
        return $data;
    }

    public function transaction(string $txId): array
    {
        self::check(self::matches('/\A[0-9a-fA-F]{64}\z/', $txId), 'Invalid transaction ID.');
        $status = $this->network();
        $id = strtoupper($txId);
        $data = $this->get('transaction/'.$id);
        self::check(($data['verified'] ?? null) === true && is_int($data['votes'] ?? null)
            && $data['votes'] >= $status['quorum'] && $data['votes'] <= $status['validatorCount']
            && ($data['tx']['id'] ?? null) === $id
            && ($data['tx']['chainId'] ?? null) === 'orethium-local-1'
            && ($data['tx']['action']['network'] ?? null) === $this->network
            && self::matches(self::PIN, $data['blockHash'] ?? null), 'Receipt mismatch.');
        return $data;
    }

    public function paymentRequest(string $to, int $amount, string $reference, int $minutes = 15): array
    {
        self::check($amount > 0 && $amount <= 1000000000000000
            && self::matches('/\A[A-Za-z0-9_-]{4,48}\z/', $reference) && $minutes > 0 && $minutes <= 1440,
            'Invalid integer micro-OTH amount, reference or expiry.');
        $this->portfolio($to); // Ask the reader to validate the exact address checksum.
        return ['format'=>'OTH-PAY-1', 'network'=>$this->network, 'to'=>$to,
            'amount'=>$amount, 'reference'=>$reference, 'expiresAt'=>self::millis()+60000*$minutes];
    }
}

if (PHP_SAPI === 'cli' && realpath($_SERVER['SCRIPT_FILENAME'] ?? '') === __FILE__) {
    try {
        $port = getenv('OTH_READER_PORT');
        $number = static function (string $value): int {
            if (!preg_match('/\A(?:0|[1-9][0-9]{0,15})\z/', $value)) {
                throw new InvalidArgumentException('Invalid integer.');
            }
            return (int) $value;
        };
        $reader = new OrethiumReader((string) getenv('OTH_GENESIS'), (string) getenv('OTH_NETWORK'),
            $port === false ? 19749 : $number($port));
        $result = match ([$argv[1] ?? '', $argc]) {
            ['network',2] => $reader->network(),
            ['portfolio',3], ['portfolio',4] => $reader->portfolio($argv[2], $number($argv[3] ?? '0')),
            ['transaction',3] => $reader->transaction($argv[2]),
            ['resolve',3] => $reader->resolve($argv[2]),
            ['request',6] => $reader->paymentRequest($argv[2],$number($argv[3]),$argv[4],$number($argv[5])),
            default => throw new InvalidArgumentException('Check sdk/CLIENTS.md for arguments.'),
        };
        echo json_encode($result, JSON_THROW_ON_ERROR | JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES), PHP_EOL;
    } catch (Throwable $error) {
        fwrite(STDERR, "Orethium reader failed. Check pins, local status and arguments.\n");
        exit(1);
    }
}
