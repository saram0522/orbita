// Service Worker for Orbita Todo App
// 오프라인 알림 및 캐싱 관리

const CACHE_NAME = "orbita-v1.0.0"
const STATIC_CACHE_NAME = "orbita-static-v1.0.0"

// 캐시할 정적 리소스
const STATIC_RESOURCES = [
  "/",
  "/index.html",
  "/manifest.json",
  "https://fonts.googleapis.com/css2?family=Inter:wght@300;400;500;600;700;800;900&display=swap",
  "https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.0.0-beta3/css/all.min.css",
  "https://cdn.jsdelivr.net/npm/fullcalendar@5.10.2/main.min.css",
  "https://cdn.jsdelivr.net/npm/fullcalendar@5.10.2/main.min.js",
  "https://cdn.jsdelivr.net/npm/fullcalendar@5.10.2/locales-all.min.js",
]

// 알림 스케줄러 저장소
const scheduledNotifications = new Map()
const notificationTimers = new Map()

// Service Worker 설치
self.addEventListener("install", (event) => {
  console.log("Service Worker 설치 중...")

  event.waitUntil(
    Promise.all([
      // 정적 리소스 캐싱
      caches
        .open(STATIC_CACHE_NAME)
        .then((cache) => {
          return cache.addAll(STATIC_RESOURCES)
        }),
      // 즉시 활성화
      self.skipWaiting(),
    ]),
  )
})

// Service Worker 활성화
self.addEventListener("activate", (event) => {
  console.log("Service Worker 활성화됨")

  event.waitUntil(
    Promise.all([
      // 이전 캐시 정리
      caches
        .keys()
        .then((cacheNames) => {
          return Promise.all(
            cacheNames.map((cacheName) => {
              if (cacheName !== CACHE_NAME && cacheName !== STATIC_CACHE_NAME) {
                console.log("이전 캐시 삭제:", cacheName)
                return caches.delete(cacheName)
              }
            }),
          )
        }),
      // 모든 클라이언트 제어
      self.clients.claim(),
      // IndexedDB에서 예약된 알림 복원
      restoreScheduledNotifications(),
    ]),
  )
})

// 네트워크 요청 가로채기 (캐시 우선 전략)
self.addEventListener("fetch", (event) => {
  // Firebase 요청은 캐시하지 않음
  if (
    event.request.url.includes("firebase") ||
    event.request.url.includes("googleapis") ||
    event.request.method !== "GET"
  ) {
    return
  }

  event.respondWith(
    caches.match(event.request).then((cachedResponse) => {
      if (cachedResponse) {
        return cachedResponse
      }

      return fetch(event.request)
        .then((response) => {
          // 성공적인 응답만 캐시
          if (response.status === 200) {
            const responseClone = response.clone()
            caches.open(CACHE_NAME).then((cache) => {
              cache.put(event.request, responseClone)
            })
          }
          return response
        })
        .catch(() => {
          // 오프라인 시 기본 페이지 반환
          if (event.request.mode === "navigate") {
            return caches.match("/index.html")
          }
        })
    }),
  )
})

// 메시지 처리 (메인 앱과의 통신)
self.addEventListener("message", async (event) => {
  const { type, data, notificationId } = event.data

  switch (type) {
    case "SCHEDULE_NOTIFICATION":
      await scheduleNotification(data)
      break
    case "CANCEL_NOTIFICATION":
      cancelNotification(notificationId)
      break
    case "GET_SCHEDULED_NOTIFICATIONS":
      const notifications = Array.from(scheduledNotifications.values())
      event.ports[0].postMessage({ notifications })
      break
  }
})

// 알림 스케줄링
async function scheduleNotification(notificationData) {
  const { id, scheduledTime, title, body, icon, badge, tag, actions, todoId } = notificationData
  const now = Date.now()
  const delay = scheduledTime - now

  if (delay <= 0) {
    // 즉시 알림 표시
    await showNotification(notificationData)
    return
  }

  // 알림 데이터 저장
  scheduledNotifications.set(id, notificationData)

  // IndexedDB에 저장
  await saveNotificationToIndexedDB(notificationData)

  // 타이머 설정
  const timerId = setTimeout(async () => {
    await showNotification(notificationData)
    scheduledNotifications.delete(id)
    notificationTimers.delete(id)
    await removeNotificationFromIndexedDB(id)
  }, delay)

  notificationTimers.set(id, timerId)

  console.log(`알림 예약됨: ${new Date(scheduledTime).toLocaleString()}`)
}

// 알림 취소
function cancelNotification(notificationId) {
  if (notificationTimers.has(notificationId)) {
    clearTimeout(notificationTimers.get(notificationId))
    notificationTimers.delete(notificationId)
  }

  if (scheduledNotifications.has(notificationId)) {
    scheduledNotifications.delete(notificationId)
  }

  removeNotificationFromIndexedDB(notificationId)
  console.log(`알림 취소됨: ${notificationId}`)
}

// 알림 표시
async function showNotification(notificationData) {
  const { title, body, icon, badge, tag, actions, todoId, requireInteraction } = notificationData

  try {
    await self.registration.showNotification(title, {
      body,
      icon: icon || "/favicon.ico",
      badge: badge || "/favicon.ico",
      tag: tag || "orbita-todo",
      requireInteraction: requireInteraction || true,
      actions: actions || [
        {
          action: "complete",
          title: "완료",
          icon: "/icons/check.png",
        },
        {
          action: "view",
          title: "보기",
          icon: "/icons/view.png",
        },
      ],
      data: {
        todoId,
        notificationId: notificationData.id,
      },
      vibrate: [200, 100, 200],
      silent: false,
    })

    console.log("알림 표시됨:", title)
  } catch (error) {
    console.error("알림 표시 실패:", error)
  }
}

// 알림 클릭 처리
self.addEventListener("notificationclick", (event) => {
  const { action } = event
  const { todoId, notificationId } = event.notification.data

  event.notification.close()

  event.waitUntil(
    (async () => {
      const clients = await self.clients.matchAll({ type: "window" })

      if (action === "complete") {
        // 할 일 완료 처리 메시지 전송
        if (clients.length > 0) {
          clients[0].postMessage({
            type: "COMPLETE_TODO",
            todoId,
          })
          clients[0].focus()
        }
      } else {
        // 앱 열기 또는 포커스
        if (clients.length > 0) {
          clients[0].postMessage({
            type: "NOTIFICATION_CLICKED",
            todoId,
          })
          clients[0].focus()
        } else {
          // 새 창 열기
          await self.clients.openWindow("/")
        }
      }
    })(),
  )
})

// 알림 닫기 처리
self.addEventListener("notificationclose", (event) => {
  console.log("알림이 닫혔습니다:", event.notification.tag)
})

// IndexedDB 관련 함수들
async function openNotificationDB() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open("OrbitaNotifications", 1)

    request.onerror = () => reject(request.error)
    request.onsuccess = () => resolve(request.result)

    request.onupgradeneeded = (event) => {
      const db = event.target.result
      if (!db.objectStoreNames.contains("notifications")) {
        const store = db.createObjectStore("notifications", { keyPath: "id" })
        store.createIndex("scheduledTime", "scheduledTime", { unique: false })
        store.createIndex("userId", "userId", { unique: false })
      }
    }
  })
}

async function saveNotificationToIndexedDB(notification) {
  try {
    const db = await openNotificationDB()
    const transaction = db.transaction(["notifications"], "readwrite")
    const store = transaction.objectStore("notifications")
    store.put(notification)
    return new Promise((resolve, reject) => {
      transaction.oncomplete = () => resolve()
      transaction.onerror = () => reject(transaction.error)
    })
  } catch (error) {
    console.error("알림 저장 실패:", error)
  }
}

async function removeNotificationFromIndexedDB(notificationId) {
  try {
    const db = await openNotificationDB()
    const transaction = db.transaction(["notifications"], "readwrite")
    const store = transaction.objectStore("notifications")
    store.delete(notificationId)
    return new Promise((resolve, reject) => {
      transaction.oncomplete = () => resolve()
      transaction.onerror = () => reject(transaction.error)
    })
  } catch (error) {
    console.error("알림 삭제 실패:", error)
  }
}

async function getAllNotificationsFromIndexedDB() {
  try {
    const db = await openNotificationDB()
    const transaction = db.transaction(["notifications"], "readonly")
    const store = transaction.objectStore("notifications")
    return new Promise((resolve, reject) => {
      const request = store.getAll()
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error)
    })
  } catch (error) {
    console.error("알림 목록 조회 실패:", error)
    return []
  }
}

// Service Worker 재시작 시 예약된 알림 복원
async function restoreScheduledNotifications() {
  try {
    const notifications = await getAllNotificationsFromIndexedDB()
    const now = Date.now()
    let restored = 0
    for (const notification of notifications) {
      const delay = notification.scheduledTime - now
      if (delay > 0) {
        try {
          await scheduleNotification(notification)
          restored++
        } catch (e) {
          console.error("알림 재예약 실패:", notification.id, e)
        }
      } else {
        await removeNotificationFromIndexedDB(notification.id)
      }
    }
    console.log(`${restored}개의 알림을 복원했습니다.`)
  } catch (error) {
    console.error("알림 복원 실패:", error)
  }
}

// 백그라운드 동기화 (향후 확장용)
self.addEventListener("sync", (event) => {
  if (event.tag === "background-sync") {
    event.waitUntil(doBackgroundSync())
  }
})

async function doBackgroundSync() {
  // 백그라운드에서 데이터 동기화 로직
  console.log("백그라운드 동기화 실행")
}

// 푸시 알림 처리 (향후 확장용)
self.addEventListener("push", (event) => {
  if (event.data) {
    const data = event.data.json()
    event.waitUntil(showNotification(data))
  }
})

console.log("Orbita Service Worker 로드됨")
