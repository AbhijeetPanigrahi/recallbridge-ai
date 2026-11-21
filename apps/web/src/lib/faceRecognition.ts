'use client';

import { useEffect, useState, useRef, useCallback } from 'react';

export type FaceMatchResult = {
  person_id: string | null;
  display_name: string | null;
  distance: number;
  confidence: 'high' | 'medium' | 'low' | 'unknown';
  is_ambiguous: boolean;
};

export type FaceEnrollmentSample = {
  descriptor: number[];
  quality: {
    score: number;
    passed: boolean;
    reason?: string;
  };
};

export type DetectedFace = {
  track_id: string;
  box: {
    x: number;
    y: number;
    width: number;
    height: number;
  };
  descriptor: number[];
  match: FaceMatchResult;
};

type TrackRecord = {
  track_id: string;
  box: { x: number; y: number; width: number; height: number };
  lastSeen: number;
  person_id: string | null;
  display_name: string | null;
  confidence: 'high' | 'medium' | 'low' | 'unknown';
  distance: number;
  is_ambiguous: boolean;
  history: string[];
};

function calculateIoU(
  a: { x: number; y: number; width: number; height: number },
  b: { x: number; y: number; width: number; height: number }
): number {
  const x1 = Math.max(a.x, b.x);
  const y1 = Math.max(a.y, b.y);
  const x2 = Math.min(a.x + a.width, b.x + b.width);
  const y2 = Math.min(a.y + a.height, b.y + b.height);
  const intersection = Math.max(0, x2 - x1) * Math.max(0, y2 - y1);
  const union = a.width * a.height + b.width * b.height - intersection;
  return union > 0 ? intersection / union : 0;
}

export function useFaceRecognition() {
  const [modelsLoaded, setModelsLoaded] = useState(false);
  const [modelLoadingError, setModelLoadingError] = useState<string | null>(null);
  const faceapiRef = useRef<any>(null);
  const tracksRef = useRef<Map<string, TrackRecord>>(new Map());
  const nextTrackIdRef = useRef<number>(1);

  // Load models on client mount
  useEffect(() => {
    let isMounted = true;
    async function load() {
      try {
        // Dynamic import to prevent SSR issues
        const faceapi = await import('@vladmandic/face-api');
        faceapiRef.current = faceapi;

        const MODEL_URL = '/models';
        await Promise.all([
          faceapi.nets.ssdMobilenetv1.loadFromUri(MODEL_URL),
          faceapi.nets.faceLandmark68Net.loadFromUri(MODEL_URL),
          faceapi.nets.faceRecognitionNet.loadFromUri(MODEL_URL),
        ]);

        if (isMounted) {
          setModelsLoaded(true);
        }
      } catch (err) {
        if (isMounted) {
          console.error('Failed to load face-api models:', err);
          setModelLoadingError(
            err instanceof Error ? err.message : 'Failed to load face detection models'
          );
        }
      }
    }

    load();
    return () => {
      isMounted = false;
    };
  }, []);

  // Detect single face and extract descriptor
  const extractFaceDescriptor = useCallback(
    async (
      input: HTMLVideoElement | HTMLCanvasElement | HTMLImageElement
    ): Promise<{
      descriptor: number[] | null;
      error?: string;
    }> => {
      const faceapi = faceapiRef.current;
      if (!faceapi || !modelsLoaded) {
        return { descriptor: null, error: 'Models not loaded yet' };
      }

      try {
        // Detect with landmarks and descriptor
        const detection = await faceapi
          .detectSingleFace(
            input,
            new faceapi.SsdMobilenetv1Options({ minConfidence: 0.5 })
          )
          .withFaceLandmarks()
          .withFaceDescriptor();

        if (!detection) {
          return { descriptor: null, error: 'No face detected' };
        }

        // Convert Float32Array to standard array
        const descArray = Array.from(detection.descriptor) as number[];
        return { descriptor: descArray };
      } catch (err) {
        return {
          descriptor: null,
          error: err instanceof Error ? err.message : 'Error extracting face descriptor',
        };
      }
    },
    [modelsLoaded]
  );

  // Match a query descriptor against enrolled templates
  const matchDescriptor = useCallback(
    (
      queryDescriptor: number[],
      enrolledTemplates: Array<{
        person_id: string;
        display_name: string;
        descriptors: number[][];
      }>,
      threshold: number = 0.55,
      ambiguityMargin: number = 0.05
    ): FaceMatchResult => {
      const faceapi = faceapiRef.current;
      if (!faceapi || !enrolledTemplates.length) {
        return {
          person_id: null,
          display_name: null,
          distance: 1.0,
          confidence: 'unknown',
          is_ambiguous: false,
        };
      }

      // Calculate min distance to each enrolled person
      const matches: Array<{
        person_id: string;
        display_name: string;
        minDistance: number;
      }> = [];

      for (const enrolled of enrolledTemplates) {
        let minD = 10.0;
        for (const desc of enrolled.descriptors) {
          // Euclidean distance between two 128-d vectors
          const dist = faceapi.euclideanDistance(queryDescriptor, desc);
          if (dist < minD) {
            minD = dist;
          }
        }
        matches.push({
          person_id: enrolled.person_id,
          display_name: enrolled.display_name,
          minDistance: minD,
        });
      }

      // Sort by distance ascending (closest first)
      matches.sort((a, b) => a.minDistance - b.minDistance);

      const best = matches[0];
      const secondBest = matches[1];

      // Check threshold
      if (best.minDistance > threshold) {
        return {
          person_id: null,
          display_name: null,
          distance: best.minDistance,
          confidence: 'unknown',
          is_ambiguous: false,
        };
      }

      // Check ambiguity (is the top match significantly closer than the runner-up?)
      const isAmbiguous =
        secondBest && secondBest.minDistance - best.minDistance < ambiguityMargin;

      if (isAmbiguous) {
        return {
          person_id: null,
          display_name: null,
          distance: best.minDistance,
          confidence: 'low',
          is_ambiguous: true,
        };
      }

      // Determine qualitative calibrated confidence label
      let confidence: 'high' | 'medium' | 'low' = 'low';
      if (best.minDistance < 0.40) {
        confidence = 'high';
      } else if (best.minDistance < 0.50) {
        confidence = 'medium';
      }

      return {
        person_id: best.person_id,
        display_name: best.display_name,
        distance: best.minDistance,
        confidence,
        is_ambiguous: false,
      };
    },
    []
  );

  // Detect multiple faces, track them across frames, and recognize against enrolled people with 1-to-1 uniqueness
  const detectAndRecognizeFaces = useCallback(
    async (
      input: HTMLVideoElement | HTMLCanvasElement | HTMLImageElement,
      enrolledTemplates: Array<{
        person_id: string;
        display_name: string;
        descriptors: number[][];
      }>,
      threshold: number = 0.55,
      ambiguityMargin: number = 0.05
    ): Promise<{
      faces: DetectedFace[];
      error?: string;
    }> => {
      const faceapi = faceapiRef.current;
      if (!faceapi || !modelsLoaded) {
        return { faces: [], error: 'Models not loaded yet' };
      }

      try {
        const detections = await faceapi
          .detectAllFaces(
            input,
            new faceapi.SsdMobilenetv1Options({ minConfidence: 0.5 })
          )
          .withFaceLandmarks()
          .withFaceDescriptors();

        if (!detections || !detections.length) {
          const now = Date.now();
          for (const [id, track] of tracksRef.current.entries()) {
            if (now - track.lastSeen > 1500) {
              tracksRef.current.delete(id);
            }
          }
          return { faces: [] };
        }

        const now = Date.now();
        type MatchCandidate = {
          faceIdx: number;
          person_id: string;
          display_name: string;
          distance: number;
        };

        const allCandidates: MatchCandidate[] = [];
        const perFaceRankings: Record<number, Array<{ person_id: string; display_name: string; distance: number }>> = {};

        detections.forEach((det: any, fIdx: number) => {
          const desc = Array.from(det.descriptor) as number[];
          const personDistances: Array<{ person_id: string; display_name: string; distance: number }> = [];

          for (const person of enrolledTemplates) {
            let minD = 10.0;
            for (const pDesc of person.descriptors) {
              const d = faceapi.euclideanDistance(desc, pDesc);
              if (d < minD) minD = d;
            }
            personDistances.push({
              person_id: person.person_id,
              display_name: person.display_name,
              distance: minD,
            });
            if (minD <= threshold) {
              allCandidates.push({
                faceIdx: fIdx,
                person_id: person.person_id,
                display_name: person.display_name,
                distance: minD,
              });
            }
          }

          personDistances.sort((a, b) => a.distance - b.distance);
          perFaceRankings[fIdx] = personDistances;
        });

        // Greedy 1-to-1 assignment: sorted by distance ascending so closest match gets priority
        allCandidates.sort((a, b) => a.distance - b.distance);

        const assignedFaces = new Map<number, { person_id: string; display_name: string; distance: number }>();
        const assignedPersons = new Set<string>();

        for (const cand of allCandidates) {
          if (assignedFaces.has(cand.faceIdx)) continue;
          if (assignedPersons.has(cand.person_id)) continue;

          // Check ambiguity with the runner-up for this face
          const rankings = perFaceRankings[cand.faceIdx] || [];
          const runnerUp = rankings.find((r) => r.person_id !== cand.person_id);
          const isAmbiguous = runnerUp && runnerUp.distance - cand.distance < ambiguityMargin;

          if (!isAmbiguous) {
            assignedFaces.set(cand.faceIdx, {
              person_id: cand.person_id,
              display_name: cand.display_name,
              distance: cand.distance,
            });
            assignedPersons.add(cand.person_id);
          }
        }

        // Map detections to tracks and produce final DetectedFace array
        const resultFaces: DetectedFace[] = [];
        const activeTrackIds = new Set<string>();

        detections.forEach((det: any, fIdx: number) => {
          const box = {
            x: det.detection.box.x,
            y: det.detection.box.y,
            width: det.detection.box.width,
            height: det.detection.box.height,
          };
          const descriptor = Array.from(det.descriptor) as number[];

          // Match result for this face
          let matchResult: FaceMatchResult;
          const assigned = assignedFaces.get(fIdx);
          const rankings = perFaceRankings[fIdx] || [];
          const bestDistance = rankings[0]?.distance ?? 1.0;
          const secondBestDistance = rankings[1]?.distance ?? 1.0;
          const isAmbiguous = rankings.length > 1 && secondBestDistance - bestDistance < ambiguityMargin;

          if (assigned) {
            let conf: 'high' | 'medium' | 'low' = 'low';
            if (assigned.distance < 0.40) conf = 'high';
            else if (assigned.distance < 0.50) conf = 'medium';

            matchResult = {
              person_id: assigned.person_id,
              display_name: assigned.display_name,
              distance: assigned.distance,
              confidence: conf,
              is_ambiguous: false,
            };
          } else {
            matchResult = {
              person_id: null,
              display_name: null,
              distance: bestDistance,
              confidence: isAmbiguous ? 'low' : 'unknown',
              is_ambiguous: Boolean(isAmbiguous),
            };
          }

          // Match against existing tracks using IoU
          let matchedTrackId: string | null = null;
          let bestIoU = 0.25;

          for (const [tId, track] of tracksRef.current.entries()) {
            if (activeTrackIds.has(tId)) continue;
            const iou = calculateIoU(box, track.box);
            if (iou > bestIoU) {
              bestIoU = iou;
              matchedTrackId = tId;
            }
          }

          if (!matchedTrackId) {
            matchedTrackId = `track_${nextTrackIdRef.current++}`;
            tracksRef.current.set(matchedTrackId, {
              track_id: matchedTrackId,
              box,
              lastSeen: now,
              person_id: matchResult.person_id,
              display_name: matchResult.display_name,
              confidence: matchResult.confidence,
              distance: matchResult.distance,
              is_ambiguous: matchResult.is_ambiguous,
              history: matchResult.person_id ? [matchResult.person_id] : [],
            });
          } else {
            const track = tracksRef.current.get(matchedTrackId)!;
            track.box = box;
            track.lastSeen = now;
            if (matchResult.person_id) {
              track.history.push(matchResult.person_id);
              if (track.history.length > 5) track.history.shift();
            } else {
              track.history = [];
            }
            track.person_id = matchResult.person_id;
            track.display_name = matchResult.display_name;
            track.confidence = matchResult.confidence;
            track.distance = matchResult.distance;
            track.is_ambiguous = matchResult.is_ambiguous;
          }

          activeTrackIds.add(matchedTrackId);

          resultFaces.push({
            track_id: matchedTrackId,
            box,
            descriptor,
            match: matchResult,
          });
        });

        // Clean up stale tracks
        for (const [id, track] of tracksRef.current.entries()) {
          if (now - track.lastSeen > 1500) {
            tracksRef.current.delete(id);
          }
        }

        return { faces: resultFaces };
      } catch (err) {
        return {
          faces: [],
          error: err instanceof Error ? err.message : 'Error detecting multiple faces',
        };
      }
    },
    [modelsLoaded]
  );

  return {
    modelsLoaded,
    modelLoadingError,
    extractFaceDescriptor,
    matchDescriptor,
    detectAndRecognizeFaces,
  };
}
