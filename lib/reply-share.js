// 답 첫머리 지키기(features/reply_jump_start.js)와 QR 책장(qr_shelf)이 같이 보는 값. 서로의 파일을 부르지 않게 여기에 둔다
export const replyShare = {
    replyHold: null,           // 첫 줄로(features/reply_jump_start.js)가 지금 첫머리를 지키는 답 메시지(qr_shelf/messages.js 가 지울 때 그 자리를 지킴)
    midRerun: false,           // 중간 메시지의 QR 답을 넘겨서 다시 돌리는 중(features/reply_jump_start.js 가 손대지 않게)
};
