let modelsReady: Promise<void> | null = null
let faceApiModule: Promise<typeof import('@vladmandic/face-api')> | null = null

function getFaceApi() {
  if (!faceApiModule) {
    faceApiModule = import('@vladmandic/face-api').catch((error: unknown) => {
      faceApiModule = null
      throw error
    })
  }
  return faceApiModule
}

export async function loadFaceModels() {
  if (!modelsReady) {
    modelsReady = getFaceApi().then((faceapi) => Promise.all([
      faceapi.nets.tinyFaceDetector.loadFromUri('/models'),
      faceapi.nets.faceLandmark68Net.loadFromUri('/models'),
      faceapi.nets.faceRecognitionNet.loadFromUri('/models'),
    ])).then(() => undefined).catch((error: unknown) => {
      modelsReady = null
      throw error
    })
  }
  await modelsReady
}

export async function detectFaceDescriptors(
  source: HTMLVideoElement | HTMLImageElement,
) {
  await loadFaceModels()
  const faceapi = await getFaceApi()
  return faceapi.detectAllFaces(
    source,
    new faceapi.TinyFaceDetectorOptions({ inputSize: 320, scoreThreshold: 0.55 }),
  ).withFaceLandmarks().withFaceDescriptors()
}

export function descriptorToVector(descriptor: Float32Array) {
  const values = Array.from(descriptor)
  if (values.length !== 128 || values.some((value) => !Number.isFinite(value))) {
    throw new Error('O modelo facial não gerou um vetor válido de 128 valores.')
  }
  return `[${values.join(',')}]`
}
