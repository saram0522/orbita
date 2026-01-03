import { doc, setDoc, collection, getDocs } from "https://www.gstatic.com/firebasejs/10.12.4/firebase-firestore.js";

// 토스트 메시지 표시 함수
export function showToast(message) {
    const toast = document.createElement('div');
    toast.className = 'toast';
    toast.textContent = message;
    document.body.appendChild(toast);
    
    // 애니메이션 완료 후 요소 제거
    setTimeout(() => {
        toast.remove();
    }, 3000);
}

// 토큰 기반 공유 기능
export async function shareTodoWithToken(todoId, todo, user, db) {
    try {
        if (!user) {
            showToast('로그인이 필요합니다.');
            throw new Error('로그인이 필요합니다.');
        }

        // 더 안전한 토큰 생성 (UUID + timestamp)
        const token = `${Date.now().toString(36)}${Math.random().toString(36).substring(2)}${Math.random().toString(36).substring(2)}`;
        
        if (!todo) {
            showToast('공유할 할 일을 찾을 수 없습니다.');
            throw new Error('공유할 할 일을 찾을 수 없습니다.');
        }

        // userId/todos/todoId/sharedTokens/{token} 경로에 토큰 정보 저장
        const tokenRef = doc(db, "users", user.uid, "todos", todoId, "sharedTokens", token);
        await setDoc(tokenRef, {
            todoId: todoId,
            todo: {
                text: todo.text,
                priority: todo.priority,
                tag: todo.tag,
                date: formatLocalDate(todo.date),
                time: todo.time ? todo.time.toTimeString().slice(0, 5) : null
            },
            ownerId: user.uid,
            ownerEmail: user.email,
            permission: "view", // 링크 공유는 기본적으로 보기 권한만 제공
            createdAt: new Date(),
            expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000), // 24시간 후 만료
            lastAccessed: null,
            accessCount: 0,
            status: 'active'
        });

        showToast('공유 링크가 생성되었습니다.');
        return token;
    } catch (error) {
        console.error('토큰 생성 실패:', error);
        showToast('공유 링크 생성에 실패했습니다.');
        throw error;
    }
}

// 공유 상태 확인
export async function checkShareStatus(todoId, user, db) {
    try {
        if (!user) return null;

        const tokenRefs = collection(db, "users", user.uid, "todos", todoId, "sharedTokens");
        const tokenDocs = await getDocs(tokenRefs);
        
        const emailRefs = collection(db, "users", user.uid, "todos", todoId, "sharedUsers");
        const emailDocs = await getDocs(emailRefs);

        return {
            tokenShares: tokenDocs.docs.map(doc => ({
                token: doc.id,
                ...doc.data(),
                expiresAt: doc.data().expiresAt.toDate()
            })),
            emailShares: emailDocs.docs.map(doc => doc.data())
        };
    } catch (error) {
        console.error('공유 상태 확인 실패:', error);
        showToast('공유 상태를 확인하는데 실패했습니다.');
        return null;
    }
}

// Web Share API 또는 네이티브 공유 모달 표시
export async function shareWithNative(todo, token, user, origin) {
    const shareText = `
📝 할 일: ${todo.text}
🚩 우선순위: ${todo.priority}
${todo.tag ? `🏷️ 태그: ${todo.tag}\n` : ''}
${todo.date ? `📅 날짜: ${formatLocalDate(todo.date)}` : ''}
${todo.time ? `⏰ 시간: ${todo.time.toTimeString().slice(0, 5)}` : ''}`.trim();

    const shareUrl = `${origin}/shared.html?token=${token}&uid=${user.uid}&todoId=${todo.id}`;

    if (navigator.share) {
        try {
            await navigator.share({
                title: 'Orbita Todo',
                text: shareText,
                url: shareUrl
            });
            showToast('공유되었습니다!');
        } catch (err) {
            if (err.name !== 'AbortError') {
                showNativeShareModal(shareText, shareUrl);
            }
        }
    } else {
        showNativeShareModal(shareText, shareUrl);
    }
}

// 네이티브 공유 모달 표시
function showNativeShareModal(shareText, shareUrl) {
    const modal = document.createElement('div');
    modal.className = 'native-share-modal';
    modal.innerHTML = `
        <div class="native-share-content">
            <h3>공유하기</h3>
            <div class="share-text">${shareText}</div>
            <div class="share-url">${shareUrl}</div>
            <div class="share-buttons">
                <button class="share-modal-btn copy-text">
                    <i class="fas fa-copy"></i> 텍스트 복사
                </button>
                <button class="share-modal-btn copy-url">
                    <i class="fas fa-link"></i> URL 복사
                </button>
                <button class="share-modal-btn email">
                    <i class="fas fa-envelope"></i> 이메일로 보내기
                </button>
            </div>
        </div>
    `;

    document.body.appendChild(modal);

    // 버튼 이벤트 핸들러
    modal.querySelector('.copy-text').addEventListener('click', () => {
        navigator.clipboard.writeText(shareText);
        showToast('텍스트가 복사되었습니다');
    });

    modal.querySelector('.copy-url').addEventListener('click', () => {
        navigator.clipboard.writeText(shareUrl);
        showToast('URL이 복사되었습니다');
    });

    modal.querySelector('.email').addEventListener('click', () => {
        const mailSubject = encodeURIComponent('Orbita Todo 공유');
        const mailBody = encodeURIComponent(shareText + '\n\n' + shareUrl);
        window.location.href = `mailto:?subject=${mailSubject}&body=${mailBody}`;
    });

    // 배경 클릭시 모달 닫기
    modal.addEventListener('click', (e) => {
        if (e.target === modal) {
            modal.remove();
        }
    });

    // ESC 키로 모달 닫기
    const handleEscape = (e) => {
        if (e.key === 'Escape') {
            modal.remove();
            document.removeEventListener('keydown', handleEscape);
        }
    };
    document.addEventListener('keydown', handleEscape);
}

// 날짜 포맷 함수
function formatLocalDate(date) {
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

// 공유 방식 선택 다이얼로그 (모던 팝업)
async function selectShareMethod() {
    return new Promise((resolve) => {
        // 기존 모달 제거
        document.querySelectorAll('.share-method-dialog').forEach(el => el.remove());
        const dialog = document.createElement('div');
        dialog.className = 'share-method-dialog';
        dialog.style.position = 'fixed';
        dialog.style.top = '0';
        dialog.style.left = '0';
        dialog.style.width = '100vw';
        dialog.style.height = '100vh';
        dialog.style.background = 'rgba(0,0,0,0.35)';
        dialog.style.display = 'flex';
        dialog.style.alignItems = 'center';
        dialog.style.justifyContent = 'center';
        dialog.style.zIndex = '9999';
        dialog.innerHTML = `
            <div class="share-method-content" style="background:var(--card-bg,#222);padding:2rem 2.5rem;border-radius:1rem;box-shadow:0 8px 32px rgba(0,0,0,0.18);min-width:320px;text-align:center;">
                <h2 style="margin-bottom:1.5rem;font-size:1.25rem;">공유 방법 선택</h2>
                <button class="share-method-btn" data-method="token" style="width:100%;margin-bottom:1rem;padding:0.9rem 0;font-size:1.1rem;border-radius:0.5rem;background:var(--primary-color,#4f46e5);color:#fff;border:none;cursor:pointer;display:flex;align-items:center;justify-content:center;gap:0.5rem;"><i class="fas fa-link"></i> 링크로 공유</button>
                <button class="share-method-btn" data-method="email" style="width:100%;padding:0.9rem 0;font-size:1.1rem;border-radius:0.5rem;background:var(--secondary-color,#818cf8);color:#fff;border:none;cursor:pointer;display:flex;align-items:center;justify-content:center;gap:0.5rem;"><i class="fas fa-envelope"></i> 이메일로 공유</button>
                <button class="share-method-btn-cancel" style="margin-top:1.5rem;background:none;border:none;color:#aaa;font-size:1rem;cursor:pointer;">취소</button>
            </div>
        `;
        document.body.appendChild(dialog);
        dialog.querySelectorAll('.share-method-btn').forEach(btn => {
            btn.addEventListener('click', () => {
                dialog.remove();
                resolve(btn.dataset.method);
            });
        });
        dialog.querySelector('.share-method-btn-cancel').onclick = () => {
            dialog.remove();
            resolve(null);
        };
        dialog.addEventListener('click', (e) => {
            if (e.target === dialog) {
                dialog.remove();
                resolve(null);
            }
        });
        const handleEscape = (e) => {
            if (e.key === 'Escape') {
                dialog.remove();
                resolve(null);
                document.removeEventListener('keydown', handleEscape);
            }
        };
        document.addEventListener('keydown', handleEscape);
    });
}

// 공유 통합 함수: 공유 방식 선택 후, 해당 방식에 맞는 공유 실행
export async function shareWithNativeFlexible(todo, user, db, origin) {
    const shareMethod = await selectShareMethod();
    if (!shareMethod) return;

    if (shareMethod === 'token') {
        // 토큰 기반 공유
        const token = await shareTodoWithToken(todo.id.toString(), todo, user, db);
        if (!token) return;
        const shareText = `📝 할 일: ${todo.text}\n🚩 우선순위: ${todo.priority}\n${todo.tag ? `🏷️ 태그: ${todo.tag}` : ''}\n${todo.date ? `📅 날짜: ${formatLocalDate(todo.date)}` : ''}\n${todo.time ? `⏰ 시간: ${todo.time.toTimeString().slice(0, 5)}` : ''}`.trim();
        const shareUrl = `${origin}/shared.html?token=${token}&uid=${user.uid}&todoId=${todo.id}`;
        if (navigator.share) {
            try {
                await navigator.share({
                    title: 'Orbita Todo',
                    text: shareText,
                    url: shareUrl
                });
                showToast('공유되었습니다!');
            } catch (err) {
                if (err.name !== 'AbortError') {
                    showNativeShareModal(shareText, shareUrl);
                }
            }
        } else {
            showNativeShareModal(shareText, shareUrl);
        }
    } else if (shareMethod === 'email') {
        // 이메일 입력 모달
        const email = await new Promise((resolve) => {
            // 기존 모달 제거
            document.querySelectorAll('.share-method-dialog').forEach(el => el.remove());
            const modal = document.createElement('div');
            modal.className = 'share-method-dialog';
            modal.style.position = 'fixed';
            modal.style.top = '0';
            modal.style.left = '0';
            modal.style.width = '100vw';
            modal.style.height = '100vh';
            modal.style.background = 'rgba(0,0,0,0.35)';
            modal.style.display = 'flex';
            modal.style.alignItems = 'center';
            modal.style.justifyContent = 'center';
            modal.style.zIndex = '9999';
            modal.innerHTML = `
                <div class="share-method-content" style="background:var(--card-bg,#222);padding:2rem 2.5rem;border-radius:1rem;box-shadow:0 8px 32px rgba(0,0,0,0.18);min-width:320px;text-align:center;">
                    <h2 style="margin-bottom:1.5rem;font-size:1.15rem;">이메일로 공유</h2>
                    <input type="email" class="todo-input" placeholder="이메일 주소 입력" style="width:90%;padding:0.7rem 1rem;font-size:1rem;border-radius:0.5rem;border:1px solid #ccc;margin-bottom:1.2rem;">
                    <button class="share-method-btn send-email" style="width:100%;padding:0.9rem 0;font-size:1.1rem;border-radius:0.5rem;background:var(--secondary-color,#818cf8);color:#fff;border:none;cursor:pointer;display:flex;align-items:center;justify-content:center;gap:0.5rem;"><i class="fas fa-paper-plane"></i> 공유하기</button>
                    <button class="share-method-btn-cancel" style="margin-top:1.5rem;background:none;border:none;color:#aaa;font-size:1rem;cursor:pointer;">취소</button>
                </div>
            `;
            document.body.appendChild(modal);
            const input = modal.querySelector('input[type="email"]');
            const btn = modal.querySelector('.send-email');
            btn.addEventListener('click', () => {
                const val = input.value.trim();
                if (val) {
                    modal.remove();
                    resolve(val);
                } else {
                    showToast('이메일 주소를 입력하세요');
                }
            });
            modal.querySelector('.share-method-btn-cancel').onclick = () => {
                modal.remove();
                resolve(null);
            };
            modal.addEventListener('click', (e) => {
                if (e.target === modal) {
                    modal.remove();
                    resolve(null);
                }
            });
            input.addEventListener('keydown', (e) => {
                if (e.key === 'Enter') {
                    btn.click();
                }
            });
            const handleEscape = (e) => {
                if (e.key === 'Escape') {
                    modal.remove();
                    resolve(null);
                    document.removeEventListener('keydown', handleEscape);
                }
            };
            document.addEventListener('keydown', handleEscape);
            setTimeout(() => input.focus(), 100);
        });
        if (!email) return;
        // 이메일 앱 바로 실행
        const shareText = `📝 할 일: ${todo.text}\n🚩 우선순위: ${todo.priority}\n${todo.tag ? `🏷️ 태그: ${todo.tag}` : ''}\n${todo.date ? `📅 날짜: ${formatLocalDate(todo.date)}` : ''}\n${todo.time ? `⏰ 시간: ${todo.time.toTimeString().slice(0, 5)}` : ''}`.trim();
        const mailto = `mailto:${encodeURIComponent(email)}?subject=${encodeURIComponent('Orbita Todo 공유')}&body=${encodeURIComponent(shareText)}`;
        window.location.href = mailto;
        showToast('이메일 앱이 열립니다.');
    }
}
