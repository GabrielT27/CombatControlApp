import { copyFile, mkdir } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'

const modelFiles = [
  'tiny_face_detector_model-weights_manifest.json',
  'tiny_face_detector_model.bin',
  'face_landmark_68_model-weights_manifest.json',
  'face_landmark_68_model.bin',
  'face_recognition_model-weights_manifest.json',
  'face_recognition_model.bin',
]
const sourceDirectory = new URL('../node_modules/@vladmandic/face-api/model/', import.meta.url)
const targetDirectory = new URL('../public/models/', import.meta.url)

await mkdir(fileURLToPath(targetDirectory), { recursive: true })
await Promise.all(modelFiles.map((file) => copyFile(
  new URL(file, sourceDirectory),
  new URL(file, targetDirectory),
)))
console.log(`Copied ${modelFiles.length} face model files to public/models.`)
