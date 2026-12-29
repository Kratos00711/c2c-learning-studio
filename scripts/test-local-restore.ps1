# Creates and destroys only its own disposable Compose project. No hosted URLs accepted.
param([switch]$WithConcurrency)
$ErrorActionPreference = 'Stop'
$repo = Split-Path -Parent $PSScriptRoot
$project = 'venture_restore_' + [guid]::NewGuid().ToString('N').Substring(0, 12)
Push-Location -LiteralPath $repo
try {
    docker compose -p $project up -d --build --wait
    if ($LASTEXITCODE -ne 0) { throw 'Disposable PostgreSQL startup failed' }
    docker compose -p $project exec -T db bash /workspace/run_tests.sh
    if ($LASTEXITCODE -ne 0) { throw 'SQL regression failed before backup' }
    $container = docker compose -p $project ps -q db
    if ($LASTEXITCODE -ne 0 -or -not $container) { throw 'Disposable container not found' }
    if ($WithConcurrency) {
        $tests = @(Get-ChildItem -LiteralPath (Join-Path $repo 'tests') -Filter '*concurrency.test.mjs' | Sort-Object Name | ForEach-Object { 'tests/' + $_.Name })
        if ($tests.Count -eq 0) { throw 'No concurrency tests discovered' }
        docker run --pull never --rm --network "container:$container" `
            --mount "type=bind,source=$repo\tests,target=/workspace/tests,readonly" `
            --mount "type=bind,source=$repo\node_modules,target=/workspace/node_modules,readonly" `
            --workdir /workspace --env VENTURE_TEST_PG_PASSWORD=local-test-only-not-production `
            node:22-bookworm-slim node --test --test-concurrency=1 --test-reporter=tap @tests
        if ($LASTEXITCODE -ne 0) { throw 'Concurrency regression failed' }
    }
    docker cp (Join-Path $PSScriptRoot 'test-local-restore.sh') "${container}:/tmp/test-local-restore.sh"
    if ($LASTEXITCODE -ne 0) { throw 'Could not copy restore drill' }
    docker compose -p $project exec -T db bash /tmp/test-local-restore.sh
    if ($LASTEXITCODE -ne 0) { throw 'Restore drill failed' }
} finally {
    docker compose -p $project down -v
    $cleanupExit = $LASTEXITCODE
    Pop-Location
    if ($cleanupExit -ne 0) { throw 'Disposable project cleanup failed' }
}
