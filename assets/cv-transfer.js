/* Snap & Match: ephemeral, opt-in PDF transfer over PeerJS/WebRTC. */
const cvTransfer = (() => {
  const MAX = 10 * 1024 * 1024, TTL = 10 * 60 * 1000;
  let receiver = null, sender = null;
  const token = () => Array.from(crypto.getRandomValues(new Uint8Array(16)), n => n.toString(16).padStart(2,'0')).join('');
  const el = id => document.getElementById(id);
  const status = (id, msg) => {const e=el(id); if(e)e.textContent=msg;};
  const kill = s => { if(!s)return; clearTimeout(s.timer); clearTimeout(s.ack); try{s.conn?.close()}catch{} try{s.peer?.destroy()}catch{} };
  function close(){const r=receiver;receiver=null;kill(r);const s=sender;sender=null;kill(s)}
  async function validPDF(f) {
    if(!f || f.size<5) throw Error('File PDF trống hoặc không đọc được.');
    if(f.size>MAX) throw Error('PDF vượt quá giới hạn 10 MB.');
    const head = new Uint8Array(await f.slice(0,1024).arrayBuffer());
    if(!/%PDF-\d\.\d/.test(String.fromCharCode(...head))) throw Error('Không đọc được nội dung PDF. Hãy xuất lại file dưới dạng PDF.');
    return f;
  }
  function receive(onFile) {
    close();
    if(!window.Peer || !window.QRCode || !window.RTCPeerConnection){status('cvQrStatus','Thiết bị không hỗ trợ kết nối QR. Bạn vẫn có thể chọn PDF trực tiếp.');return;}
    const r={id:'snapcv-'+token(),secret:token(),peer:null,conn:null,completed:false};
    receiver=r;
    const live=()=>receiver===r;
    function fail(msg){if(!live())return;status('cvQrStatus',msg);el('cvQrCode')?.replaceChildren();const l=el('cvQrLink');if(l)l.hidden=true;receiver=null;kill(r);}
    try {
      r.peer=new Peer(r.id,{debug:0});
      r.timer=setTimeout(()=>fail('Mã QR đã hết hạn. Chạm “Tạo mã mới” để tiếp tục.'),TTL);
      r.peer.on('open',()=>{
        if(!live())return;
        const url=new URL(location.href);url.search='';url.hash='cv='+r.id+'.'+r.secret;
        const q=el('cvQrCode');if(!q)return;q.replaceChildren();
        new QRCode(q,{text:url.href,width:200,height:200,correctLevel:QRCode.CorrectLevel.M,colorDark:'#25212a',colorLight:'#ffffff'});
        const l=el('cvQrLink');if(l){l.href=url.href;l.hidden=false;}
        status('cvQrStatus','Mở camera điện thoại và quét mã. Đừng rời màn hình này.');
      });
      r.peer.on('connection',conn=>{
        if(!live()||r.completed){conn.close();return;}
        let authenticated=false,receiving=false;
        const authTimeout=setTimeout(()=>{if(!authenticated)conn.close()},10000);
        conn.on('data',async data=>{
          if(!live()||r.completed)return;
          if(!authenticated){
            if(data?.type!=='hello'||data.secret!==r.secret||r.conn){conn.close();return;}
            clearTimeout(authTimeout);authenticated=true;r.conn=conn;conn.send({type:'ready'});
            status('cvQrStatus','Đã kết nối điện thoại. Đang chờ bạn gửi PDF…');return;
          }
          if(receiving||data?.type!=='pdf')return;
          receiving=true;
          try{
            const raw=data.bytes;
            // PeerJS may return a Uint8Array after reassembling large binary messages.
            const isBuffer=Object.prototype.toString.call(raw)==='[object ArrayBuffer]';
            const isView=ArrayBuffer.isView(raw);
            const isBlob=Object.prototype.toString.call(raw)==='[object Blob]';
            if(!isBuffer&&!isView&&!isBlob)throw Error('Không đọc được dữ liệu truyền từ điện thoại. Vui lòng gửi lại.');
            const size=isBlob?raw.size:raw.byteLength;
            if(size>MAX)throw Error('PDF vượt quá giới hạn 10 MB.');
            let name=typeof data.name==='string'&&data.name.trim()?data.name.trim():'CV.pdf';
            if(!/\.pdf$/i.test(name))name+='.pdf';
            const bytes=isView?new Uint8Array(raw.buffer,raw.byteOffset,raw.byteLength):raw;
            const f=await validPDF(new File([bytes],name,{type:'application/pdf'}));
            if(!live())return;
            onFile(f);r.completed=true;conn.send({type:'accepted',name:f.name});
            status('cvQrStatus','✓ Đã nhận CV từ điện thoại!');
            el('cvQrCode')?.replaceChildren();const l=el('cvQrLink');if(l)l.hidden=true;
            clearTimeout(r.timer);r.timer=setTimeout(()=>{if(live()){receiver=null;kill(r)}},2500);
          }catch(e){receiving=false;conn.send({type:'rejected',message:e.message});status('cvQrStatus',e.message);}
        });
        conn.on('close',()=>{clearTimeout(authTimeout);if(live()&&r.conn===conn&&!r.completed){r.conn=null;status('cvQrStatus','Điện thoại đã ngắt kết nối. Quét lại mã để thử lại.')}});
        conn.on('error',()=>{if(live()&&r.conn===conn&&!r.completed){r.conn=null;status('cvQrStatus','Kết nối bị gián đoạn. Hãy quét lại mã.')}});
      });
      r.peer.on('error',()=>fail('Không mở được kết nối QR. Tạo mã mới hoặc chọn PDF trực tiếp.'));
      r.peer.on('disconnected',()=>{if(live()&&!r.completed)fail('Mất kết nối. Chạm “Tạo mã mới” để thử lại.')});
    }catch(e){fail('Không thể tạo mã QR. Hãy chọn PDF trực tiếp.')}
  }
  function mobile(code){
    const match=/^(snapcv-[a-f0-9]{32})\.([a-f0-9]{32})$/.exec(code);
    show(`<div class="card left" style="max-width:560px;margin:auto"><h2>Gửi CV đến Snap & Match ✿</h2><p>Chọn PDF từ điện thoại để chuyển đến photobooth đang mở. Không gửi CV đến trung tâm tuyển dụng.</p><label for="cvMobileFile">File PDF (tối đa 10 MB)</label><input type="file" id="cvMobileFile" accept="application/pdf,.pdf"><p id="cvMobileStatus" role="status" aria-live="polite">Đang kết nối với photobooth…</p><button id="cvSend" disabled>Gửi CV →</button><p class="muted">Giữ cả hai màn hình mở khi chuyển. Chỉ gửi CV nếu bạn tin tưởng thiết bị nhận.</p></div>`);
    if(!match||!window.Peer||!window.RTCPeerConnection){status('cvMobileStatus','Mã QR không hợp lệ hoặc thiết bị không hỗ trợ. Quét mã mới.');return;}
    const s={peer:null,conn:null,ready:false,sent:false};sender=s;
    const live=()=>sender===s;
    const btn=el('cvSend');
    const fail=msg=>{if(!live()||s.sent)return;status('cvMobileStatus',msg);btn.disabled=true;sender=null;kill(s)};
    try{
      s.peer=new Peer(undefined,{debug:0});
      s.timer=setTimeout(()=>fail('Không kết nối được. Hãy đưa hai thiết bị cùng Wi-Fi và quét mã mới.'),30000);
      s.peer.on('open',()=>{
        if(!live())return;
        const conn=s.peer.connect(match[1],{reliable:true,serialization:'binary'});s.conn=conn;
        conn.on('open',()=>{if(live())conn.send({type:'hello',secret:match[2]})});
        conn.on('data',data=>{
          if(!live())return;
          if(data?.type==='ready'){clearTimeout(s.timer);s.ready=true;btn.disabled=false;status('cvMobileStatus','Đã kết nối. Chọn file và nhấn Gửi CV.')}
          if(data?.type==='accepted'){s.sent=true;clearTimeout(s.ack);status('cvMobileStatus','✓ Đã chuyển CV thành công! Bạn có thể quay lại photobooth.');btn.textContent='✓ Đã gửi';btn.disabled=true;el('cvMobileFile').disabled=true;s.timer=setTimeout(()=>{if(live()){sender=null;kill(s)}},1500)}
          if(data?.type==='rejected'){clearTimeout(s.ack);btn.disabled=false;status('cvMobileStatus',data.message||'File bị từ chối. Thử lại.')}
        });
        conn.on('close',()=>fail('Kết nối đã đóng. Nếu iPad chưa nhận được CV, hãy quét mã mới.'));
        conn.on('error',()=>fail('Lỗi kết nối. Hãy thử quét mã mới.'));
      });
      s.peer.on('error',()=>fail('Không tìm thấy photobooth. Hãy giữ iPad mở và quét mã mới.'));
      btn.onclick=async()=>{
        if(!live()||!s.ready||s.sent)return;btn.disabled=true;
        try{const f=await validPDF(el('cvMobileFile').files[0]);const bytes=await f.arrayBuffer();if(!live())return;
          status('cvMobileStatus','Đang chuyển CV… Vui lòng chờ xác nhận.');
          s.conn.send({type:'pdf',name:f.name,bytes});
          s.ack=setTimeout(()=>fail('Chưa nhận được xác nhận. Kiểm tra iPad và quét mã mới nếu cần.'),45000);
        }catch(e){if(live()){btn.disabled=false;status('cvMobileStatus',e.message)}}
      };
    }catch(e){fail('Không mở được kết nối. Quét mã mới để thử lại.')}
  }
  window.addEventListener('pagehide',close);
  return {receive,mobile,validPDF,close};
})();
