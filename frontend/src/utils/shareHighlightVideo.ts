// 통화 하이라이트 영상을 휴대폰 공유창(카카오톡 등)으로 보내고,
// 공유 API를 지원하지 않는 환경(PC 등)에서만 파일 다운로드로 대신하는 함수.
// - 동시/중복 탭 잠금(shareInFlight) + 공유 시트 호출 후 다운로드 팝업이 연달아 뜨는 이중 팝업 버그 방지.

let shareInFlight = false;

export async function shareHighlightVideo(params: {
  videoUrl: string;
  filename: string;
  childName: string;
}): Promise<"shared" | "downloaded" | "cancelled"> {
  if (shareInFlight) return "cancelled";
  shareInFlight = true;

  const { videoUrl, filename, childName } = params;
  let nativeShareInvoked = false;

  try {
    if (typeof navigator !== "undefined" && typeof navigator.share === "function") {
      try {
        const blob = await (await fetch(videoUrl)).blob();
        // MediaRecorder의 ";codecs=..." 접미사는 일부 모바일 OS 공유 시트에서 오류를 유발하므로 기본 MIME만 사용
        const cleanMime = (blob.type || "").split(";")[0].trim() || "video/mp4";
        const file = new File([blob], filename, { type: cleanMime });

        if (typeof navigator.canShare === "function" && navigator.canShare({ files: [file] })) {
          nativeShareInvoked = true;
          await navigator.share({
            title: `${childName}와 산타할아버지의 영상통화`,
            // 받은 사람이 서비스를 찾아올 수 있도록 주소를 함께 보낸다
            text: `산타링에서 산타할아버지와 영상통화를 했어요. ${window.location.origin}`,
            files: [file],
          });
          return "shared";
        }
      } catch (err) {
        // 사용자가 공유창을 닫았거나 OS 공유창이 이미 뜬 뒤 종료된 경우,
        // 브라우저 다운로드 하단 팝업을 연달아 또 띄우지 않고 깔끔히 종료한다.
        if (nativeShareInvoked) {
          return "cancelled";
        }
        if (err instanceof DOMException && err.name === "AbortError") {
          return "cancelled";
        }
      }
    }

    const a = document.createElement("a");
    a.href = videoUrl;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    return "downloaded";
  } finally {
    // 모바일 터치 잔여 이벤트로 즉시 재호출되지 않도록 짧은 쿨다운 후 잠금 해제
    window.setTimeout(() => {
      shareInFlight = false;
    }, 350);
  }
}
