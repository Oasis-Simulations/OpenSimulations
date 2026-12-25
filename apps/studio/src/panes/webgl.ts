let answer: boolean | null = null;
/** Can this browser draw the room at all? Asked once; the test context is given back at once. */
export function hasWebgl(): boolean {
  if (answer !== null) return answer;
  try {
    const gl = document.createElement('canvas').getContext('webgl2');
    answer = !!gl;
    gl?.getExtension('WEBGL_lose_context')?.loseContext();
  } catch {
    answer = false;
  }
  return answer;
}
