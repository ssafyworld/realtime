export function withTimeout<T>(task: Promise<T>, ms: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`${ms}ms 안에 끝나지 않았습니다`)), ms)
    task.then(resolve, reject).finally(() => clearTimeout(timer))
  })
}
