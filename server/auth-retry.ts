// Retry only provider reads: the caller must not use this for sign-in or writes.
export async function retryAuthRead<T extends { error: { status?: number } | null }>(
  operation: () => Promise<T>, pause: () => Promise<void> = () => new Promise(resolve => setTimeout(resolve, 250)),
): Promise<T> {
  const first = await operation();
  const status = first.error?.status;
  if (!first.error || (typeof status === 'number' && status > 0 && status < 500)) return first;
  await pause();
  return operation();
}
