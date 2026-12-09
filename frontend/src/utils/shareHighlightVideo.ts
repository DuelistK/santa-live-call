// 통화 하이라이트 영상을 휴대폰 공유창(카카오톡 등)으로 보내고, 파일 공유가 안 되면 다운로드로 대신하는 함수

export async function shareHighlightVideo(params: {
  videoUrl: string;
  filename: string;
  childName: string;
}): Promise<"shared" | "downloaded" | "cancelled"> {
  const { videoUrl, filename, childName } = params;
  try {
    const blob = await (await fetch(videoUrl)).blob();
    const file = new File([blob], filename, { type: blob.type || "video/webm" });
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      await navigator.share({
        title: `${childName}와 산타할아버지의 영상통화`,
        // 받은 사람이 서비스를 찾아올 수 있도록 주소를 함께 보낸다
        text: `산타링에서 산타할아버지와 영상통화를 했어요. ${window.location.origin}`,
        files: [file],
      });
      return "shared";
    }
  } catch (err) {
    // 사용자가 공유창을 닫은 경우에는 다운로드하지 않는다
    if (err instanceof DOMException && err.name === "AbortError") return "cancelled";
  }

  const a = document.createElement("a");
  a.href = videoUrl;
  a.download = filename;
  a.click();
  return "downloaded";
}
