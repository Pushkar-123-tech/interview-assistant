import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { LoaderCircle } from "lucide-react";

import { CameraAnalyzer } from "../../behavioral-analysis/camera";
import LiveAudioBehavior from "../../behavioral-analysis/microphone/components/LiveAudioBehavior";


import CameraPanel from "../components/CameraPanel";
import InterviewTimer from "../components/InterviewTimer";
import WarningModal from "../components/WarningModal";

import useCamera from "../hooks/useCamera";
import useMicrophone from "../hooks/useMicrophone";
import useSpeechRecognition from "../hooks/useSpeechRecognition";
import useSpeechSynthesis from "../hooks/useSpeechSynthesis";
import {
  buildInterviewQuestions,
  completeInterview as saveCompletedInterview,
  createInterview,
  getNextInterviewQuestion,
  getInterviewResult,
  submitAnswer,
} from "../services/interviewService";

/* =========================================================
   INTERVIEW ROOM
========================================================= */

const readStoredConfig = () => {
  try {
    const stored = sessionStorage.getItem("interviewConfig");
    return stored ? JSON.parse(stored) : null;
  } catch (error) {
    console.error("Unable to read interview configuration:", error);
    return null;
  }
};

const TESTING_OPTIONS_KEY = "interviewTestingOptions";
const normalizeTestingOptions = (stored) => ({
  questionApiEnabled: stored?.questionApiEnabled === true,
  reportApiEnabled: stored?.reportApiEnabled === true,
});

const readTestingOptions = () => {
  const defaults = { questionApiEnabled: false, reportApiEnabled: false };
  try {
    const stored = JSON.parse(localStorage.getItem(TESTING_OPTIONS_KEY) || "null");
    if (stored && typeof stored === "object") return normalizeTestingOptions(stored);
  } catch (error) {
    console.error("Unable to read interview testing options:", error);
  }

  try {
    const config = JSON.parse(sessionStorage.getItem("interviewConfig") || "null");
    if (config?.testingOptions && typeof config.testingOptions === "object") {
      return normalizeTestingOptions(config.testingOptions);
    }
  } catch (error) {
    console.error("Unable to read interview testing options from setup:", error);
  }
  return defaults;
};

const InterviewRoom = () => {
  const navigate = useNavigate();
  const [config] = useState(readStoredConfig);
  const [testingOptions, setTestingOptions] = useState(readTestingOptions);
  const testingOptionsRef = useRef(testingOptions);

  /* =======================================================
     INTERVIEW STATE
  ======================================================= */

  const [questions, setQuestions] = useState([]);
  const [currentQuestion, setCurrentQuestion] = useState(0);
  const [transcript, setTranscript] = useState("");
  const [showWarning, setShowWarning] = useState(false);
  const [warningType, setWarningType] = useState("end");
  const [phoneWarningCount, setPhoneWarningCount] = useState(0);
  const warningOpenRef = useRef(false);
  const [questionSpeaking, setQuestionSpeaking] = useState(false);
  const [answerSaved, setAnswerSaved] = useState(false);
  const [saving, setSaving] = useState(false);
  const [startingAnswer, setStartingAnswer] = useState(false);
  const [generatingNext, setGeneratingNext] = useState(false);
  const [draftingNextQuestion, setDraftingNextQuestion] = useState(false);
  const [nextQuestionDraft, setNextQuestionDraft] = useState(null);
  const [nextQuestionDraftError, setNextQuestionDraftError] = useState("");
  const [sessionReady, setSessionReady] = useState(false);
  const [interviewId, setInterviewId] = useState("");
  const [interviewStartedAt, setInterviewStartedAt] = useState("");
  const [saveError, setSaveError] = useState("");
  const [finishing, setFinishing] = useState(false);
  const answerStartedAtRef = useRef(null);
  const answerDurationMsRef = useRef(0);
  const finishPromiseRef = useRef(null);
  const finishInterviewRef = useRef(null);
  const transcriptRef = useRef("");
  const questionApiEnabledRef = useRef(testingOptions.questionApiEnabled);
  const phoneDetectedRef = useRef(false);
  const phoneWarningCountRef = useRef(0);
  const phoneDetectionTimerRef = useRef(null);
  const previewStartedForQuestionRef = useRef(-1);
  const cameraSamplesRef = useRef({
    lastTimestamp: 0,
    sampleCount: 0,
    faceSamples: 0,
    eyeContactTotal: 0,
    stabilityTotal: 0,
    headMovementTotal: 0,
    facialEngagementTotal: 0,
    behavioralStressTotal: 0,
    lookingAwaySamples: 0,
    blinkCount: 0,
    blinkRatePerMinute: 0,
    phoneDetectionAvailable: false,
  });
  const audioMetricsRef = useRef({
    speakingSeconds: 0,
    longPauses: 0,
    lastSpeakingSeconds: 0,
    lastLongPauses: 0,
  });
  const turnAudioMetricsRef = useRef({
    speakingSeconds: 0,
    pauseDurationSeconds: 0,
    lastSpeakingSeconds: 0,
    lastSilenceSeconds: 0,
  });
  const updateTranscript = useCallback((value) => {
    transcriptRef.current = value;
    setTranscript(value);
    setAnswerSaved(false);
  }, []);
  const updateTestingOption = (option, enabled) => {
    const updatedOptions = { ...testingOptionsRef.current, [option]: enabled };
    testingOptionsRef.current = updatedOptions;
    questionApiEnabledRef.current = updatedOptions.questionApiEnabled;
    setTestingOptions(updatedOptions);
    try {
      localStorage.setItem(TESTING_OPTIONS_KEY, JSON.stringify(updatedOptions));
    } catch (error) {
      console.error("Unable to save interview testing options:", error);
    }

    const activeId = sessionStorage.getItem("activeInterviewId");
    if (activeId) {
      sessionStorage.setItem("activeInterviewQuestionApiId", activeId);
      sessionStorage.setItem("activeInterviewQuestionApiEnabled", String(updatedOptions.questionApiEnabled));
    }
  };
  const saveActiveQuestionIndex = (index, activeId = interviewId) => {
    if (!activeId) return;
    sessionStorage.setItem("activeInterviewQuestionApiId", activeId);
    sessionStorage.setItem("activeInterviewQuestionIndex", String(index));
  };
  const handleCameraMetrics = useCallback((metrics) => {
    const accumulator = cameraSamplesRef.current;
    if (!metrics.timestamp || metrics.timestamp <= accumulator.lastTimestamp) return;
    accumulator.lastTimestamp = metrics.timestamp;
    accumulator.sampleCount += 1;
    accumulator.phoneDetectionAvailable = metrics.phoneDetectionAvailable === true;
    if (metrics.phoneDetected && !phoneDetectedRef.current) {
      if (phoneWarningCountRef.current === 0) {
        phoneWarningCountRef.current = 1;
        setPhoneWarningCount(1);
        phoneDetectionTimerRef.current = setTimeout(() => {
          if (phoneDetectedRef.current && phoneWarningCountRef.current === 1) {
            phoneWarningCountRef.current = 2;
            setPhoneWarningCount(2);
          }
        }, 10000);
      } else if (phoneWarningCountRef.current < 2) {
        phoneWarningCountRef.current = 2;
        setPhoneWarningCount(2);
      }
    }
    if (!metrics.phoneDetected && phoneDetectedRef.current && phoneDetectionTimerRef.current) {
      clearTimeout(phoneDetectionTimerRef.current);
      phoneDetectionTimerRef.current = null;
    }
    phoneDetectedRef.current = Boolean(metrics.phoneDetected);
    if (metrics.faceDetected && metrics.lookingAway) accumulator.lookingAwaySamples += 1;
    accumulator.blinkCount = metrics.blinkCount || 0;
    accumulator.blinkRatePerMinute = metrics.blinkRate || 0;
    if (metrics.faceDetected) {
      accumulator.faceSamples += 1;
      accumulator.eyeContactTotal += metrics.eyeContactScore || 0;
      accumulator.stabilityTotal += metrics.headStabilityScore || 0;
      accumulator.headMovementTotal += metrics.headMovement || 0;
      accumulator.facialEngagementTotal += metrics.facialExpressiveness || 0;
      accumulator.behavioralStressTotal += metrics.behavioralStressIndicator || 0;
    }
  }, []);
  const handleAudioMetrics = useCallback((metrics, isAnswering) => {
    const accumulator = audioMetricsRef.current;
    const turnAccumulator = turnAudioMetricsRef.current;
    const speakingSeconds = metrics.speakingSeconds || 0;
    const longPauses = metrics.longPauses || 0;
    const silenceSeconds = metrics.silenceSeconds || 0;
    if (speakingSeconds < accumulator.lastSpeakingSeconds) {
      accumulator.lastSpeakingSeconds = speakingSeconds;
      accumulator.lastLongPauses = longPauses;
      turnAccumulator.lastSpeakingSeconds = speakingSeconds;
      turnAccumulator.lastSilenceSeconds = silenceSeconds;
      return;
    }

    if (isAnswering) {
      const speakingDelta = speakingSeconds - accumulator.lastSpeakingSeconds;
      const silenceDelta = silenceSeconds >= turnAccumulator.lastSilenceSeconds
        ? silenceSeconds - turnAccumulator.lastSilenceSeconds
        : silenceSeconds;
      accumulator.speakingSeconds += speakingDelta;
      accumulator.longPauses += Math.max(0, longPauses - accumulator.lastLongPauses);
      turnAccumulator.speakingSeconds += speakingDelta;
      turnAccumulator.pauseDurationSeconds += silenceDelta;
    }
    accumulator.lastSpeakingSeconds = speakingSeconds;
    accumulator.lastLongPauses = longPauses;
    turnAccumulator.lastSpeakingSeconds = speakingSeconds;
    turnAccumulator.lastSilenceSeconds = silenceSeconds;
  }, []);
  const getTurnTelemetry = useCallback((answer) => {
    const words = answer.trim().split(/\s+/).filter(Boolean);
    const turnAudioMetrics = turnAudioMetricsRef.current;
    const cameraSamples = cameraSamplesRef.current;
    const fillers = answer.match(/\b(um+|uh+|erm+|like|you know|basically)\b/gi) || [];
    return {
      wordsPerMinute: turnAudioMetrics.speakingSeconds > 0
        ? Math.round((words.length / turnAudioMetrics.speakingSeconds) * 60)
        : null,
      fillerWordCount: fillers.length,
      pauseDurationSeconds: turnAudioMetrics.speakingSeconds > 0
        ? Math.round(turnAudioMetrics.pauseDurationSeconds * 10) / 10
        : null,
      eyeContactRatio: cameraSamples.faceSamples
        ? cameraSamples.eyeContactTotal / cameraSamples.faceSamples / 100
        : null,
      headPoseStability: cameraSamples.faceSamples
        ? cameraSamples.stabilityTotal / cameraSamples.faceSamples / 100
        : null,
      facialEngagement: cameraSamples.faceSamples
        ? cameraSamples.facialEngagementTotal / cameraSamples.faceSamples / 100
        : null,
    };
  }, []);

  /* =======================================================
     CURRENT QUESTION
  ======================================================= */

  const question = questions[currentQuestion] || "";

  const isLastQuestion =
    questions.length > 0 && currentQuestion === questions.length - 1;

  const progress =
    questions.length ? ((currentQuestion + 1) / questions.length) * 100 : 0;

  useEffect(() => {
    let active = true;

    const prepareInterview = async () => {
      if (!config?.role?.trim()) {
        navigate("/interview/setup", { replace: true });
        return;
      }

      try {
        const existingId = sessionStorage.getItem("activeInterviewId");
        if (existingId) {
          const { interview } = await getInterviewResult(existingId);
          if (!active) return;
          if (interview.status === "completed") {
            navigate(`/interview/complete/${encodeURIComponent(existingId)}`, { replace: true });
            return;
          }
          if (interview.status === "processing" || interview.status === "failed") {
            navigate("/interview/processing", { replace: true });
            return;
          }

          setInterviewId(interview.id);
          setInterviewStartedAt(interview.started_at);
          setQuestions(interview.questions);
          sessionStorage.setItem("activeInterviewStartedAt", interview.started_at);

          const serverQuestion = Math.max(
            0,
            Math.min((interview.session_state?.question_count || 1) - 1, interview.questions.length - 1),
          );
          const savedQuestionId = sessionStorage.getItem("activeInterviewQuestionApiId");
          const savedQuestion = savedQuestionId === interview.id
            ? Number(sessionStorage.getItem("activeInterviewQuestionIndex"))
            : Number.NaN;
          const expectedQuestion = Number.isInteger(savedQuestion)
            ? Math.max(serverQuestion, Math.min(savedQuestion, interview.questions.length - 1))
            : serverQuestion;
          const storedApiMode = savedQuestionId === interview.id
            ? sessionStorage.getItem("activeInterviewQuestionApiEnabled")
            : null;
          const savedApiMode = storedApiMode === "true" || storedApiMode === "false"
            ? storedApiMode === "true"
            : typeof interview.configuration?.enableQuestionApi === "boolean"
              ? interview.configuration.enableQuestionApi
              : testingOptionsRef.current.questionApiEnabled;
          const restoredOptions = {
            ...testingOptionsRef.current,
            questionApiEnabled: savedApiMode,
          };
          testingOptionsRef.current = restoredOptions;
          questionApiEnabledRef.current = savedApiMode;
          setTestingOptions(restoredOptions);
          sessionStorage.setItem("activeInterviewQuestionApiId", interview.id);
          sessionStorage.setItem("activeInterviewQuestionApiEnabled", String(savedApiMode));
          sessionStorage.setItem("activeInterviewQuestionIndex", String(expectedQuestion));
          setCurrentQuestion(expectedQuestion);
        } else {
          const generatedQuestions = buildInterviewQuestions(config);
          const questionApiEnabled = testingOptionsRef.current.questionApiEnabled;
          const { interview } = await createInterview(config, generatedQuestions, questionApiEnabled);
          if (!active) return;
          setInterviewId(interview.id);
          setInterviewStartedAt(interview.started_at);
          setQuestions(generatedQuestions);
          sessionStorage.setItem("activeInterviewId", interview.id);
          sessionStorage.setItem("activeInterviewStartedAt", interview.started_at);
          sessionStorage.setItem("activeInterviewQuestionApiId", interview.id);
          sessionStorage.setItem("activeInterviewQuestionApiEnabled", String(questionApiEnabled));
          sessionStorage.setItem("activeInterviewQuestionIndex", "0");
        }

        if (active) setSessionReady(true);
      } catch (error) {
        console.error("Unable to prepare interview:", error);
        if (active) setSaveError(error.message);
      }
    };

    prepareInterview();
    return () => {
      active = false;
    };
  }, [config, navigate]);

  /* =======================================================
     CAMERA
  ======================================================= */

  const {
    videoRef,
    cameraReady,
    startCamera,
    stopCamera,
  } = useCamera();

  /* =======================================================
     MICROPHONE
  ======================================================= */

  const {
    analyser,
    microphoneReady,
    microphoneError,
    checkMicrophone,
    stopMicrophone,
  } = useMicrophone();

  /* =======================================================
     SPEECH RECOGNITION
  ======================================================= */

  const {
    listening,
    supported,
    recognitionError,
    startListening,
    stopListening,
  } = useSpeechRecognition(updateTranscript);

  /* =======================================================
     SPEECH SYNTHESIS
  ======================================================= */

  const {
    speak,
    stop: stopSpeaking,
  } = useSpeechSynthesis();

  /* =======================================================
     START CAMERA + MICROPHONE WHEN ROOM OPENS
  ======================================================= */

  useEffect(() => {
    warningOpenRef.current = showWarning;
  }, [showWarning]);

  const finishRecording = useCallback(() => {
    if (answerStartedAtRef.current !== null) {
      answerDurationMsRef.current += Date.now() - answerStartedAtRef.current;
      answerStartedAtRef.current = null;
    }
  }, []);

  useEffect(() => {
    if (!listening) finishRecording();
  }, [finishRecording, listening]);

  useEffect(() => {
    transcriptRef.current = transcript;
  }, [transcript]);

  useEffect(() => {
    if (!sessionReady || !interviewId || listening || saving || answerSaved || !transcript.trim()) {
      return undefined;
    }

    const savedTranscript = transcript.trim();
    const timer = setTimeout(async () => {
      try {
        await submitAnswer(
          interviewId,
          currentQuestion,
          savedTranscript,
          Math.round(answerDurationMsRef.current / 1000),
          getTurnTelemetry(savedTranscript),
          { evaluateAnswer: testingOptions.reportApiEnabled },
        );
        if (transcriptRef.current.trim() === savedTranscript) setAnswerSaved(true);
      } catch (error) {
        console.error("Interview answer auto-save failed:", error);
        setSaveError(error.message || "Unable to save this answer.");
      }
    }, 500);

    return () => clearTimeout(timer);
  }, [
    answerSaved,
    currentQuestion,
    getTurnTelemetry,
    interviewId,
    listening,
    saving,
    sessionReady,
    testingOptions.reportApiEnabled,
    transcript,
  ]);

  useEffect(() => {
    const answerWords = transcript.trim().split(/\s+/).filter(Boolean);
    if (!testingOptions.questionApiEnabled || !sessionReady || !interviewId || !listening || isLastQuestion ||
        answerWords.length < 8 || previewStartedForQuestionRef.current === currentQuestion) {
      return;
    }

    previewStartedForQuestionRef.current = currentQuestion;
    setDraftingNextQuestion(true);
    setNextQuestionDraftError("");
    const partialAnswer = transcript.trim();

    getNextInterviewQuestion(
      interviewId,
      currentQuestion,
      partialAnswer,
      getTurnTelemetry(partialAnswer),
      { previewOnly: true },
    )
      .then((turn) => {
        if (!questionApiEnabledRef.current || previewStartedForQuestionRef.current !== currentQuestion) return;
        if (!turn.preview || !turn.question) {
          throw new Error("The interviewer did not return a draft question.");
        }
        setNextQuestionDraft({ questionIndex: currentQuestion, question: turn.question });
      })
      .catch((error) => {
        if (!questionApiEnabledRef.current || previewStartedForQuestionRef.current !== currentQuestion) return;
        console.warn("Unable to draft the next question during the answer:", error);
        setNextQuestionDraftError(
          "A draft could not be prepared yet. The final question will still use your complete answer.",
        );
      })
      .finally(() => {
        if (previewStartedForQuestionRef.current === currentQuestion) {
          setDraftingNextQuestion(false);
        }
      });
  }, [
    currentQuestion,
    getTurnTelemetry,
    interviewId,
    isLastQuestion,
    listening,
    sessionReady,
    transcript,
    testingOptions.questionApiEnabled,
  ]);

  useEffect(() => {
    if (!config?.role?.trim()) return undefined;
    let mounted = true;

    const initializeInterviewRoom = async () => {
      try {
        await startCamera();
      } catch (error) {
        console.warn("Camera unavailable; continuing without video analysis:", error);
      }
      if (!mounted) return;
      try {
        await checkMicrophone();
      } catch (error) {
        console.warn("Microphone unavailable; text answers remain available:", error);
      }
      if (!mounted) return;
      try {
        if (
          document.fullscreenElement === null &&
          document.documentElement?.requestFullscreen
        ) {
          await document.documentElement.requestFullscreen();
        }
      } catch (error) {
        console.warn("Interview fullscreen request was blocked:", error);
      }
    };

    initializeInterviewRoom();

    const handleFullscreenChange = () => {
      if (
        document.fullscreenElement === null &&
        !warningOpenRef.current
      ) {
        setWarningType("fullscreen");
        setShowWarning(true);
      }
    };

    document.addEventListener(
      "fullscreenchange",
      handleFullscreenChange
    );

    return () => {
      mounted = false;
      document.removeEventListener(
        "fullscreenchange",
        handleFullscreenChange
      );

      stopListening();
      stopSpeaking();

      stopCamera();
      stopMicrophone();
    };
  }, [
    startCamera,
    stopCamera,
    checkMicrophone,
    stopMicrophone,
    stopListening,
    stopSpeaking,
    config,
  ]);

  /* =======================================================
     SPEAK CURRENT QUESTION
  ======================================================= */

  useEffect(() => {
    const preventCopyActions = (event) => {
      const forbiddenKeys = ["c", "x", "v", "a", "s", "p"];
      const isModifierPressed = event.ctrlKey || event.metaKey;
      const isBlockedShortcut =
        isModifierPressed &&
        typeof event.key === "string" &&
        forbiddenKeys.includes(event.key.toLowerCase());

      if (
        event.type === "copy" ||
        event.type === "cut" ||
        event.type === "paste" ||
        event.type === "contextmenu" ||
        event.type === "dragstart" ||
        event.type === "selectstart" ||
        isBlockedShortcut
      ) {
        event.preventDefault();
        event.stopPropagation();
        return false;
      }
    };

    const protectedEvents = [
      "copy",
      "cut",
      "paste",
      "contextmenu",
      "dragstart",
      "selectstart",
    ];

    protectedEvents.forEach((eventName) => {
      document.addEventListener(eventName, preventCopyActions, {
        passive: false,
      });
    });
    document.addEventListener("keydown", preventCopyActions, {
      passive: false,
    });

    const previousUserSelect = document.body.style.userSelect;
    const previousWebkitUserSelect =
      document.body.style.webkitUserSelect;
    const previousMsUserSelect = document.body.style.msUserSelect;

    document.body.style.userSelect = "none";
    document.body.style.webkitUserSelect = "none";
    document.body.style.msUserSelect = "none";

    return () => {
      protectedEvents.forEach((eventName) => {
        document.removeEventListener(
          eventName,
          preventCopyActions
        );
      });
      document.removeEventListener("keydown", preventCopyActions);

      document.body.style.userSelect = previousUserSelect;
      document.body.style.webkitUserSelect = previousWebkitUserSelect;
      document.body.style.msUserSelect = previousMsUserSelect;
    };
  }, []);

  /* eslint-disable react-hooks/set-state-in-effect */
  useEffect(() => {
    if (!question || !sessionReady) return undefined;
    setTranscript("");
    setAnswerSaved(false);
    setDraftingNextQuestion(false);
    setNextQuestionDraft(null);
    setNextQuestionDraftError("");
    setQuestionSpeaking(true);
    speak(question, () => setQuestionSpeaking(false));

    return () => {
      stopSpeaking();
    };
  }, [
    currentQuestion,
    question,
    sessionReady,
    speak,
    stopSpeaking,
  ]);
  /* eslint-enable react-hooks/set-state-in-effect */

  /* =======================================================
     START ANSWER
  ======================================================= */

  const handleStartAnswer = async () => {
    if (!sessionReady || startingAnswer || listening) {
      return;
    }

    try {
      setStartingAnswer(true);
      stopSpeaking();
      setQuestionSpeaking(false);
      setAnswerSaved(false);
      if (!microphoneReady) {
        const stream = await checkMicrophone();
        if (!stream) {
          setSaveError("Microphone access is required to record an answer.");
          return;
        }
      }
      answerStartedAtRef.current = Date.now();
      if (!startListening(transcript)) {
        answerStartedAtRef.current = null;
        setSaveError("Speech recognition could not be started. Check browser microphone and speech permissions.");
      }
    } catch (error) {
      console.error("Failed to start answering:", error);
      setSaveError(error.message || "Unable to start speech recognition.");
    } finally {
      setStartingAnswer(false);
    }
  };

  /* =======================================================
     STOP ANSWER
  ======================================================= */

  const handleStopAnswer = () => {
    finishRecording();
    stopListening();
  };

  /* =======================================================
     SAVE ANSWER
  ======================================================= */

  const persistCurrentAnswer = async () => {
    if (!transcript.trim()) return false;
    if (!interviewId) throw new Error("Interview session is not ready to save.");
    finishRecording();
    stopListening();
    setSaveError("");
    try {
      setSaving(true);
      await submitAnswer(
        interviewId,
        currentQuestion,
        transcript.trim(),
        Math.round(answerDurationMsRef.current / 1000),
        getTurnTelemetry(transcript.trim()),
        { evaluateAnswer: testingOptions.reportApiEnabled },
      );
      setAnswerSaved(true);
      return true;
    } catch (error) {
      console.error("Failed to save answer:", error);
      setSaveError(error.message || "Unable to save this answer.");
      throw error;
    } finally {
      setSaving(false);
    }
  };

  const handleSaveAnswer = async () => {
    try {
      await persistCurrentAnswer();
    } catch {
      // The error is shown next to the interview controls.
    }
  };

  const finishInterview = async () => {
    if (!interviewId || finishPromiseRef.current) return finishPromiseRef.current;
    const finishPromise = (async () => {
      setFinishing(true);
      setSaveError("");
      try {
        finishRecording();
        stopListening();
        if (transcript.trim()) await persistCurrentAnswer();
        const cameraSamples = cameraSamplesRef.current;
        const cameraMetrics = config.cameraAnalysis && cameraSamples.sampleCount
          ? {
            sampleCount: cameraSamples.sampleCount,
            faceVisiblePercent: Math.round((cameraSamples.faceSamples / cameraSamples.sampleCount) * 100),
            averageCameraFacingEstimate: cameraSamples.faceSamples
              ? Math.round(cameraSamples.eyeContactTotal / cameraSamples.faceSamples)
              : null,
            averageHeadStability: cameraSamples.faceSamples
              ? Math.round(cameraSamples.stabilityTotal / cameraSamples.faceSamples)
              : null,
            averageHeadMovement: cameraSamples.faceSamples
              ? Math.round((cameraSamples.headMovementTotal / cameraSamples.faceSamples) * 10) / 10
              : null,
            averageFacialEngagement: cameraSamples.faceSamples
              ? Math.round(cameraSamples.facialEngagementTotal / cameraSamples.faceSamples)
              : null,
            behavioralStressIndicator: cameraSamples.faceSamples
              ? Math.round(cameraSamples.behavioralStressTotal / cameraSamples.faceSamples)
              : null,
            lookingAwayPercent: cameraSamples.faceSamples
              ? Math.round((cameraSamples.lookingAwaySamples / cameraSamples.faceSamples) * 100)
              : 0,
            blinkCount: cameraSamples.blinkCount,
            blinkRatePerMinute: cameraSamples.blinkRatePerMinute,
            phoneDetectionAvailable: cameraSamples.phoneDetectionAvailable,
            phoneWarningCount: phoneWarningCountRef.current,
          }
          : null;
        await saveCompletedInterview(
          interviewId,
          {
            cameraMetrics,
            audioMetrics: audioMetricsRef.current,
          },
          { generateReport: testingOptions.reportApiEnabled },
        );
        stopSpeaking();
        stopCamera();
        stopMicrophone();
        if (document.fullscreenElement) {
          try {
            await document.exitFullscreen();
          } catch (error) {
            console.warn("Unable to exit fullscreen after interview:", error);
          }
        }
        navigate(testingOptions.reportApiEnabled
          ? "/interview/processing"
          : `/interview/complete/${encodeURIComponent(interviewId)}`);
      } catch (error) {
        console.error("Unable to complete interview:", error);
        setSaveError(error.message || "Unable to save the interview results.");
      } finally {
        setFinishing(false);
        finishPromiseRef.current = null;
      }
    })();
    finishPromiseRef.current = finishPromise;
    return finishPromise;
  };
  useEffect(() => {
    finishInterviewRef.current = finishInterview;
  });

  useEffect(() => {
    if (phoneWarningCount < 2) return undefined;
    const timer = setTimeout(() => {
      finishInterviewRef.current?.();
    }, 2500);
    return () => clearTimeout(timer);
  }, [phoneWarningCount]);
  useEffect(() => () => clearTimeout(phoneDetectionTimerRef.current), []);

  const finishInterviewGracefully = async () => {
    stopSpeaking();
    await new Promise((resolve) => speak(
      testingOptions.reportApiEnabled
        ? "Thank you for your time today. Your interview is complete, and I am preparing your personalized feedback now."
        : "Thank you for your time today. Your interview is complete, and your local practice summary is ready.",
      resolve,
    ));
    return finishInterview();
  };

  const handleNext = async () => {
    if (!transcript.trim() || listening || saving || finishing || generatingNext) return;
    if (isLastQuestion) {
      await finishInterviewGracefully();
      return;
    }

    setSaveError("");
    setGeneratingNext(true);
    try {
      await persistCurrentAnswer();
      if (testingOptions.questionApiEnabled) {
        const turn = await getNextInterviewQuestion(
          interviewId,
          currentQuestion,
          transcript.trim(),
          getTurnTelemetry(transcript.trim()),
          {
            draftQuestion: nextQuestionDraft?.questionIndex === currentQuestion
              ? nextQuestionDraft.question
              : undefined,
          },
        );
        if (turn.finished) {
          stopSpeaking();
          await new Promise((resolve) => speak(turn.closingStatement, resolve));
          await finishInterview();
          return;
        }
        setQuestions((previous) => previous.map((item, index) =>
          index === turn.questionIndex ? turn.question : item));
      }
      stopSpeaking();
      const nextQuestionIndex = currentQuestion + 1;
      setCurrentQuestion(nextQuestionIndex);
      saveActiveQuestionIndex(nextQuestionIndex);
      setTranscript("");
      setAnswerSaved(false);
      answerDurationMsRef.current = 0;
      answerStartedAtRef.current = null;
      turnAudioMetricsRef.current.speakingSeconds = 0;
      turnAudioMetricsRef.current.pauseDurationSeconds = 0;
    } catch (error) {
      setSaveError(error.message || "Unable to prepare the next question. Please try again.");
    } finally {
      setGeneratingNext(false);
    }
  };

  /* =======================================================
     END INTERVIEW
  ======================================================= */

  const handleEndInterview = () => {
    finishRecording();
    stopListening();
    stopSpeaking();

    setWarningType("end");
    setShowWarning(true);
  };

  /* =======================================================
     CONFIRM END INTERVIEW
  ======================================================= */

  const handleConfirmEnd = () => finishInterviewGracefully();

  const handleWarningClose = async () => {
    setShowWarning(false);

    if (warningType === "fullscreen") {
      try {
        if (
          document.fullscreenElement === null &&
          document.documentElement?.requestFullscreen
        ) {
          await document.documentElement.requestFullscreen();
        }
      } catch (error) {
        console.warn("Unable to restore fullscreen:", error);
      }
    }
  };

  /* =======================================================
     LISTEN TO QUESTION AGAIN
  ======================================================= */

  const handleListenQuestion = () => {
    if (listening || !question) {
      return;
    }

    stopSpeaking();
    setQuestionSpeaking(true);
    speak(question, () => setQuestionSpeaking(false));
  };

  /* =======================================================
     RENDER
  ======================================================= */

  return (
    <div className="min-h-screen bg-[#faf9f5] text-zinc-900">

      {/* =====================================================
          HEADER
      ===================================================== */}

      <header className="border-b border-zinc-200 bg-[#faf9f5]">

        <div className="mx-auto flex max-w-[1400px] items-center justify-between px-6 py-5 lg:px-10">

          <div>
            <p className="text-[11px] font-semibold tracking-[0.25em] text-[#ff5a1f]">
              03 / INTERVIEW
            </p>

            <h1 className="mt-1 text-xl font-semibold tracking-tight text-zinc-900">
                {config?.role ? `${config.role} Interview` : "Interview"}
            </h1>
          </div>

          <div className="flex items-center gap-4">

            {/* LIVE STATUS */}

            <div className="hidden items-center gap-2 sm:flex">

              <span className="h-2 w-2 animate-pulse rounded-full bg-[#ff5a1f]" />

              <span className="text-xs font-medium text-zinc-500">
                Live
              </span>

            </div>

            {sessionReady ? (
              <InterviewTimer
                initialSeconds={(Number(config.duration) || 20) * 60}
                startedAt={interviewStartedAt}
                onExpire={finishInterviewGracefully}
              />
            ) : (
              <span className="text-xs text-zinc-500" role="status">Saving session...</span>
            )}

          </div>

        </div>

      </header>


      {/* =====================================================
          MAIN
      ===================================================== */}

      <main className="mx-auto max-w-[1400px] px-6 py-7 lg:px-10">
        {saveError && (
          <div className="mb-5 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700" role="alert">
            {saveError}
            {!sessionReady && (
              <button
                type="button"
                onClick={() => navigate("/interview/setup")}
                className="ml-3 font-semibold underline"
              >
                Back to setup
              </button>
            )}
          </div>
        )}
        {phoneWarningCount > 0 && (
          <div
            className="mb-5 rounded-xl border border-orange-200 bg-orange-50 px-4 py-3 text-sm text-orange-800"
            role="alert"
            aria-live="assertive"
          >
            {phoneWarningCount >= 2
              ? `Final warning 2 of 2: another phone detection or a phone kept in view has ended the interview. ${
                testingOptions.reportApiEnabled
                  ? "Your report is being prepared now."
                  : "Your local summary is being prepared now."
              }`
              : `Warning 1 of 2: a mobile phone was detected in the camera view. Put it away now; another detection or keeping it in view will end the interview. ${
                testingOptions.reportApiEnabled
                  ? "Your report will be prepared."
                  : "A local summary will be shown."
              }`}
          </div>
        )}

        <section className="mb-7 rounded-2xl border border-[#E8D8C8] bg-[#FFFDF8] p-5 shadow-sm">
          <div className="mb-4 flex flex-wrap items-end justify-between gap-2">
            <div>
              <p className="text-[10px] font-bold uppercase tracking-[0.2em] text-[#E94716]">
                Testing controls
              </p>
              <h2 className="mt-1 text-base font-bold text-[#08142E]">AI request switches</h2>
            </div>
            <p className="text-xs text-[#64748B]">Choices are remembered in this browser.</p>
          </div>
          <div className="grid gap-3 md:grid-cols-2">
            <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-[#E7E2D8] bg-white p-4">
              <input
                type="checkbox"
                checked={testingOptions.questionApiEnabled}
                disabled={!sessionReady || (!testingOptions.questionApiEnabled && currentQuestion > 0)}
                onChange={(event) => updateTestingOption("questionApiEnabled", event.target.checked)}
                className="mt-1 h-4 w-4 accent-[#FF5A1F] disabled:cursor-not-allowed"
              />
              <span>
                <span className="block text-sm font-semibold text-[#08142E]">Adaptive question API</span>
                <span className="mt-1 block text-xs leading-5 text-[#64748B]">
                  {testingOptions.questionApiEnabled
                    ? "Adaptive next questions and live drafts may use AI requests."
                    : "Off: continue with prepared questions; no adaptive question request is made."}
                  {!testingOptions.questionApiEnabled && currentQuestion > 0 &&
                    " It cannot be re-enabled after continuing locally."}
                </span>
              </span>
            </label>
            <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-[#E7E2D8] bg-white p-4">
              <input
                type="checkbox"
                checked={testingOptions.reportApiEnabled}
                disabled={!sessionReady}
                onChange={(event) => updateTestingOption("reportApiEnabled", event.target.checked)}
                className="mt-1 h-4 w-4 accent-[#FF5A1F] disabled:cursor-not-allowed"
              />
              <span>
                <span className="block text-sm font-semibold text-[#08142E]">AI report generation</span>
                <span className="mt-1 block text-xs leading-5 text-[#64748B]">
                  {testingOptions.reportApiEnabled
                    ? "Per-answer AI evaluations and the final coaching report will use AI requests."
                    : "Off: no new answer-evaluation jobs or final report worker; show a local summary. Already queued evaluations may finish."}
                </span>
              </span>
            </label>
          </div>
          <p className="mt-3 text-[11px] leading-5 text-[#8A94A5]">
            Saving answers and interview history still uses the app backend; these switches control AI question and report generation only.
          </p>
        </section>

        {/* ===================================================
            PROGRESS
        =================================================== */}

        <section className="mb-7">

          <div className="mb-3 flex items-center justify-between">

            <p className="text-sm text-zinc-500">

              {sessionReady ? (
                <>
                  Question{" "}
                  <span className="font-semibold text-zinc-800">{currentQuestion + 1}</span>
                  {" "}of{" "}
                  {questions.length}
                </>
              ) : "Preparing your interview..."}

            </p>

            <p className="text-sm font-medium text-zinc-500">
              {Math.round(progress)}%
            </p>

          </div>

          <div className="h-[3px] overflow-hidden rounded-full bg-zinc-200">

            <div
              className="h-full rounded-full bg-[#ff5a1f] transition-all duration-500"
              style={{
                width: `${progress}%`,
              }}
            />

          </div>

        </section>


        {/* ===================================================
            MAIN GRID
        =================================================== */}

        <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_390px]">

          {/* =================================================
              LEFT COLUMN
          ================================================= */}

          <section className="min-w-0">

            {/* =================================================
                QUESTION CARD
            ================================================= */}

            <div className="rounded-[26px] border border-zinc-200 bg-white p-8 shadow-[0_8px_30px_rgba(0,0,0,0.025)] lg:p-10">

              <div className="flex items-center justify-between">

                <p className="text-[11px] font-semibold tracking-[0.2em] text-zinc-400">
                  QUESTION{" "}
                  {String(
                    currentQuestion + 1
                  ).padStart(2, "0")}
                </p>

                {questionSpeaking && (
                  <div className="flex items-center gap-2 text-xs font-medium text-[#ff5a1f]">

                    <span className="flex h-7 w-7 items-center justify-center rounded-full bg-orange-50">
                      🔊
                    </span>

                    AI is speaking

                  </div>
                )}

              </div>

              {question ? (
                <h2 className="mt-7 max-w-4xl text-3xl font-medium leading-[1.25] tracking-tight text-zinc-950 lg:text-[38px]">
                  {question}
                </h2>
              ) : (
                <div className="mt-7 flex min-h-20 items-center gap-3 text-sm text-zinc-500" role="status" aria-live="polite">
                  {saveError ? (
                    <span>Interview setup needs attention. See the message above.</span>
                  ) : (
                    <>
                      <LoaderCircle className="h-5 w-5 animate-spin text-[#ff5a1f]" aria-hidden="true" />
                      <span>Preparing your interview and first question...</span>
                    </>
                  )}
                </div>
              )}

              {generatingNext && (
                <div className="mt-6 flex items-center gap-3 rounded-xl bg-zinc-50 px-4 py-3 text-sm text-zinc-600" role="status" aria-live="polite">
                  <LoaderCircle className="h-4 w-4 animate-spin text-[#ff5a1f]" aria-hidden="true" />
                  <span>
                    {testingOptions.questionApiEnabled
                      ? "Reviewing your completed answer and preparing the next question..."
                      : "Saving your answer and loading the next prepared question..."}
                  </span>
                </div>
              )}

              <button
                type="button"
                onClick={handleListenQuestion}
                disabled={!sessionReady}
                className="mt-8 inline-flex items-center gap-2 rounded-full border border-zinc-200 px-4 py-2 text-sm font-medium text-zinc-600 transition hover:border-[#ff5a1f] hover:bg-orange-50 hover:text-[#ff5a1f] disabled:cursor-not-allowed disabled:opacity-40"
              >
                <span>🔊</span>

                Listen to question
              </button>

            </div>


            {/* =================================================
                LIVE TRANSCRIPT
            ================================================= */}

            <div className="mt-6 rounded-[26px] border border-zinc-200 bg-white p-7 shadow-[0_8px_30px_rgba(0,0,0,0.025)]">

              <div className="flex items-start justify-between gap-4">

                <div>

                  <p className="text-[11px] font-semibold tracking-[0.2em] text-zinc-400">
                    LIVE TRANSCRIPT
                  </p>

                  <p className="mt-1 text-xs text-zinc-400">
                    Speak your answer or type it if audio is unavailable.
                  </p>

                </div>

                {listening && (
                  <div className="flex shrink-0 items-center gap-2 rounded-full bg-orange-50 px-3 py-1.5 text-xs font-medium text-[#ff5a1f]">

                    <span className="h-2 w-2 animate-pulse rounded-full bg-[#ff5a1f]" />

                    Listening

                  </div>
                )}

              </div>

              {draftingNextQuestion && (
                <p className="mt-4 flex items-center gap-2 text-xs text-zinc-500" role="status" aria-live="polite">
                  <LoaderCircle className="h-4 w-4 animate-spin text-[#ff5a1f]" aria-hidden="true" />
                  Drafting your next question while you answer...
                </p>
              )}
              {nextQuestionDraft && nextQuestionDraft.questionIndex === currentQuestion && !draftingNextQuestion && (
                <p className="mt-4 text-xs text-zinc-500" role="status">
                  A draft is ready. The final question will be checked against your complete answer.
                </p>
              )}
              {nextQuestionDraftError && (
                <p className="mt-4 text-xs text-zinc-500" role="status">
                  {nextQuestionDraftError}
                </p>
              )}

              <div className="mt-6 min-h-[150px]">

                <textarea
                  aria-label="Your interview answer"
                  value={transcript}
                  onChange={(event) => updateTranscript(event.target.value)}
                  placeholder={listening
                    ? "Start speaking or type your answer here..."
                    : "Type your answer here, or use the microphone when available..."}
                  rows={5}
                  className="min-h-[150px] w-full resize-y bg-transparent text-[17px] leading-8 text-zinc-700 outline-none placeholder:text-zinc-400"
                />

              </div>

            </div>


            {/* =================================================
                ANSWER CONTROL
            ================================================= */}

            <div className="mt-6 rounded-2xl border border-zinc-200 bg-white p-4">

              <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">

                {/* STATUS */}

                <div className="flex items-center gap-3">

                  <div
                    className={`flex h-10 w-10 items-center justify-center rounded-full ${
                      listening
                        ? "bg-orange-50 text-[#ff5a1f]"
                        : "bg-zinc-100 text-zinc-500"
                    }`}
                  >
                    🎙
                  </div>

                  <div>

                    <p className="text-sm font-medium text-zinc-800">

                      {listening
                        ? "Listening to your answer"
                        : answerSaved
                        ? "Answer saved"
                        : "Ready for your answer"}

                    </p>

                    <p className="text-xs text-zinc-400">

                      {listening
                        ? "Speak clearly and explain your reasoning."
                        : "Take your time before responding."}

                    </p>

                  </div>

                </div>


                {/* ACTIONS */}

                <div className="flex flex-wrap gap-2">

                  {listening ? (

                    <button
                      type="button"
                      onClick={handleStopAnswer}
                      className="rounded-xl border border-[#ff5a1f] bg-white px-5 py-2.5 text-sm font-semibold text-[#ff5a1f] transition hover:bg-orange-50"
                    >
                      Stop answering
                    </button>

                  ) : (

                    <button
                      type="button"
                      onClick={handleStartAnswer}
                      disabled={
                        !sessionReady ||
                        questionSpeaking ||
                        !supported ||
                        startingAnswer
                      }
                      className="rounded-xl bg-[#ff5a1f] px-6 py-2.5 text-sm font-semibold text-white transition hover:bg-[#e94e18] disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      {startingAnswer
                        ? "Starting..."
                        : "🎙 Start answering"}
                    </button>

                  )}

                  <button
                    type="button"
                    onClick={handleSaveAnswer}
                    disabled={
                      !sessionReady ||
                      !transcript.trim() ||
                      saving ||
                      generatingNext ||
                      answerSaved
                    }
                    className="rounded-xl border border-zinc-200 bg-white px-5 py-2.5 text-sm font-medium text-zinc-700 transition hover:bg-zinc-50 disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    {saving
                      ? "Saving..."
                      : answerSaved
                      ? "✓ Saved"
                      : "Save answer"}
                  </button>

                </div>

                {recognitionError && (
                  <p className="mt-3 text-xs text-red-600" role="alert">
                    {recognitionError}
                  </p>
                )}
                {microphoneError && (
                  <p className="mt-2 text-xs text-zinc-500" role="status">
                    Microphone unavailable. You can continue by typing your answer.
                  </p>
                )}

              </div>

            </div>


            {/* =================================================
                BOTTOM NAVIGATION
            ================================================= */}

            <div className="mt-5 flex items-center justify-between">

              <button
                type="button"
                onClick={handleEndInterview}
                disabled={!sessionReady || finishing}
                className="rounded-xl border border-zinc-300 bg-white px-5 py-2.5 text-sm font-medium text-zinc-700 transition hover:border-zinc-400 hover:bg-zinc-50"
              >
                End interview
              </button>

              <button
                type="button"
                onClick={handleNext}
                disabled={
                  !sessionReady ||
                  !transcript.trim() ||
                  listening ||
                  saving ||
                  generatingNext ||
                  finishing
                }
                className="rounded-xl bg-zinc-900 px-6 py-2.5 text-sm font-semibold text-white transition hover:bg-zinc-700 disabled:cursor-not-allowed disabled:opacity-30"
              >
                {finishing
                  ? "Saving results..."
                  : generatingNext
                  ? <span className="inline-flex items-center gap-2"><LoaderCircle className="h-4 w-4 animate-spin" aria-hidden="true" />{testingOptions.questionApiEnabled ? "Preparing next question..." : "Loading prepared question..."}</span>
                  : isLastQuestion
                  ? "Finish interview"
                  : "Next question →"}
              </button>

            </div>

          </section>


          {/* =================================================
              RIGHT SIDEBAR
          ================================================= */}

          <aside className="space-y-5">

            {/* =================================================
                CAMERA
            ================================================= */}

            <div className="overflow-hidden rounded-[22px] border border-zinc-200 bg-white shadow-[0_8px_30px_rgba(0,0,0,0.025)]">

              <div className="flex items-center justify-between px-5 py-4">

                <div>

                  <h3 className="text-sm font-semibold text-zinc-900">
                    Your camera
                  </h3>

                  <p className="mt-0.5 text-xs text-zinc-400">
                    Stay visible during the interview
                  </p>

                </div>

                <div className="flex items-center gap-2 text-xs font-medium text-zinc-500">

                  <span
                    className={`h-2 w-2 rounded-full ${
                      cameraReady
                        ? "bg-[#ff5a1f]"
                        : "bg-zinc-300"
                    }`}
                  />

                  {cameraReady
                    ? "Camera on"
                    : "Camera unavailable"}

                </div>

              </div>

              <div className="border-t border-zinc-100 bg-zinc-100">

                <div className="aspect-video">

                  <CameraPanel
                    videoRef={videoRef}
                    cameraReady={cameraReady}
                  />

                </div>

                <div className="border-t border-zinc-200 bg-white p-3">
                  <CameraAnalyzer
                    videoRef={videoRef}
                    cameraReady={cameraReady}
                    enabled={cameraReady && Boolean(config.cameraAnalysis)}
                    onMetricsChange={handleCameraMetrics}
                  />
                </div>

              </div>

            </div>


            {/* =================================================
                MICROPHONE
            ================================================= */}

            <div className="rounded-[22px] border border-zinc-200 bg-white p-5 shadow-[0_8px_30px_rgba(0,0,0,0.025)]">
              <LiveAudioBehavior
                analyser={analyser}
                active={microphoneReady}
                error={microphoneError}
                listening={listening}
                onMetricsChange={handleAudioMetrics}
              />
            </div>


            {/* =================================================
                INTERVIEW TIP
            ================================================= */}

            <div className="rounded-[22px] border border-orange-200 bg-[#fffaf3] p-5">

              <div className="flex gap-3">

                <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#ff5a1f] text-sm font-bold text-white">
                  i
                </div>

                <div>

                  <h3 className="text-sm font-semibold text-zinc-900">
                    Interview tip
                  </h3>

                  <p className="mt-2 text-xs leading-5 text-zinc-500">
                    Take a moment to think before answering.
                    Speak clearly and explain your reasoning
                    instead of giving only the final answer.
                  </p>

                </div>

              </div>

            </div>

          </aside>

        </div>

      </main>


      {/* =====================================================
          WARNING MODAL
      ===================================================== */}

      <WarningModal
        open={showWarning}
        onClose={handleWarningClose}
        onConfirm={handleConfirmEnd}
        eyebrow={warningType === "fullscreen" ? "FULLSCREEN ALERT" : "END INTERVIEW"}
        title={
          warningType === "fullscreen"
            ? "Return to fullscreen"
            : "Are you sure?"
        }
        message={
          warningType === "fullscreen"
            ? "You exited fullscreen mode. Return to fullscreen to continue the interview without interruption."
            : testingOptions.reportApiEnabled
              ? "Your interview will end and your completed answers will be submitted for AI report generation."
              : "Your interview will end and a local summary will be prepared from your saved answers."
        }
        cancelLabel={
          warningType === "fullscreen"
            ? "Return to fullscreen"
            : "Continue interview"
        }
        confirmLabel={
          warningType === "fullscreen"
            ? "End interview"
            : "End interview"
        }
      />

    </div>
  );
};

export default InterviewRoom;