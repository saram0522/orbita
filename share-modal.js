// share-modal.js
import { showToast } from './share-utils.js';

// 이메일 공유 모달 표시
export function showEmailShareModal(todo, user, db) {
    const modal = document.createElement('div');
    modal.className = 'share-method-dialog';
    modal.innerHTML = `
        <div class="share-method-content">
            <h3>이메일로 공유</h3>
            <div class="share-form" style="margin: 1rem 0;">
                <input type="email" class="todo-input" placeholder="공유할 사용자의 이메일" style="margin-bottom: 0.5rem;">
                <div class="share-permission-toggle">
                    <label>
                        <input type="radio" name="sharePermission" value="view" checked>
                        <span><i class="fas fa-eye"></i> 보기 권한</span>
                    </label>
                    <label>
                        <input type="radio" name="sharePermission" value="edit">
                        <span><i class="fas fa-edit"></i> 수정 권한</span>
                    </label>
                </div>
                <button class="share-method-btn">
                    <i class="fas fa-paper-plane"></i> 공유하기
                </button>
            </div>
            <div class="shared-users-list">
                <h4>공유된 사용자</h4>
                <div class="shared-users"></div>
            </div>
        </div>
    `;

    document.body.appendChild(modal);

    // 공유된 사용자 목록 불러오기
    loadSharedUsers(todo.id.toString(), modal.querySelector('.shared-users'));

    // 공유 버튼 클릭 시
    const shareBtn = modal.querySelector('.share-method-btn');
    const emailInput = modal.querySelector('input[type="email"]');
    const permissionInputs = modal.querySelectorAll('input[name="sharePermission"]');

    shareBtn.addEventListener('click', async () => {
        const email = emailInput.value.trim();
        const permission = Array.from(permissionInputs).find(input => input.checked)?.value || 'view';

        if (!email) {
            showToast('이메일 주소를 입력하세요');
            return;
        }

        try {
            await shareTodoViaEmail(todo, email, permission, user, db);
            emailInput.value = '';
            showToast('공유되었습니다');
            loadSharedUsers(todo.id.toString(), modal.querySelector('.shared-users')); // 목록 새로고침
        } catch (error) {
            showToast('공유에 실패했습니다');
        }
    });

    // 배경 클릭시 닫기
    modal.addEventListener('click', (e) => {
        if (e.target === modal) {
            modal.remove();
        }
    });

    // ESC 키로 닫기
    const handleEscape = (e) => {
        if (e.key === 'Escape') {
            modal.remove();
            document.removeEventListener('keydown', handleEscape);
        }
    };
    document.addEventListener('keydown', handleEscape);
}

// 공유된 사용자 목록 불러오기
async function loadSharedUsers(todoId, container, user, db) {
    try {
        const sharedUsersRef = collection(db, "users", user.uid, "todos", todoId, "sharedUsers");
        const snapshot = await getDocs(sharedUsersRef);
        
        if (snapshot.empty) {
            container.innerHTML = '<p class="no-shares">아직 공유된 사용자가 없습니다</p>';
            return;
        }

        const sharedUsersList = document.createElement('ul');
        sharedUsersList.className = 'shared-users-list';
        
        snapshot.forEach(doc => {
            const userData = doc.data();
            const li = document.createElement('li');
            li.className = 'shared-user-item';
            li.innerHTML = `
                <div class="shared-user-info">
                    <span class="shared-user-email">${userData.email}</span>
                    <span class="shared-user-permission">${userData.permission === 'edit' ? '수정 권한' : '보기 권한'}</span>
                </div>
                <button class="remove-share-btn" data-id="${doc.id}">
                    <i class="fas fa-times"></i>
                </button>
            `;
            
            // 공유 해제 버튼 클릭 처리
            const removeBtn = li.querySelector('.remove-share-btn');
            removeBtn.addEventListener('click', async () => {
                try {
                    await removeShare(todoId, doc.id, user, db);
                    li.remove();
                    if (sharedUsersList.children.length === 0) {
                        container.innerHTML = '<p class="no-shares">아직 공유된 사용자가 없습니다</p>';
                    }
                    showToast('공유가 해제되었습니다');
                } catch (error) {
                    showToast('공유 해제에 실패했습니다');
                }
            });
            
            sharedUsersList.appendChild(li);
        });

        container.innerHTML = '';
        container.appendChild(sharedUsersList);
    } catch (error) {
        console.error('공유된 사용자 목록 로드 실패:', error);
        container.innerHTML = '<p class="error">목록을 불러오는데 실패했습니다</p>';
    }
}

// 이메일로 할 일 공유
async function shareTodoViaEmail(todo, targetEmail, permission, user, db) {
    if (!user) {
        throw new Error('로그인이 필요합니다');
    }

    try {
        // 대상 사용자 찾기
        const usersRef = collection(db, "users");
        const q = query(usersRef, where("email", "==", targetEmail));
        const querySnapshot = await getDocs(q);
        
        if (querySnapshot.empty) {
            throw new Error('해당 이메일의 사용자를 찾을 수 없습니다');
        }
        
        const targetUser = querySnapshot.docs[0];
        const todoId = todo.id.toString();

        // 공유 정보 저장
        const sharedUserRef = doc(db, "users", user.uid, "todos", todoId, "sharedUsers", targetUser.id);
        await setDoc(sharedUserRef, {
            userId: targetUser.id,
            email: targetEmail,
            permission: permission,
            sharedAt: new Date()
        });

        // 대상 사용자의 공유받은 할 일에 추가
        const targetTodoRef = doc(db, "users", targetUser.id, "sharedTodos", todoId);
        await setDoc(targetTodoRef, {
            ...todo,
            originalOwner: user.email,
            permission: permission,
            sharedAt: new Date()
        });

        return true;
    } catch (error) {
        console.error('이메일 공유 실패:', error);
        throw error;
    }
}

// 공유 해제
async function removeShare(todoId, userId, user, db) {
    try {
        // 공유자 목록에서 제거
        await deleteDoc(doc(db, "users", user.uid, "todos", todoId, "sharedUsers", userId));
        
        // 대상 사용자의 공유받은 할 일에서 제거
        await deleteDoc(doc(db, "users", userId, "sharedTodos", todoId));
        
        return true;
    } catch (error) {
        console.error('공유 해제 실패:', error);
        throw error;
    }
}
