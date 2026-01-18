import { useState, useEffect, useCallback } from "react";

type Tab = "home" | "chat" | "analysis" | "profile";

interface User {
  id: string;
  email: string;
  settings?: {
    showThinking?: boolean;
    thinkingBudget?: number;
    provider?: {
      providerType?: string;
      baseUrl?: string;
      model?: string;
      apiKey?: string;
      hasApiKey?: boolean;
    };
  };
}

interface Category {
  _id: string;
  name: string;
  icon: string;
  color: string;
}

interface Transaction {
  _id: string;
  amount: number;
  type: "income" | "expense";
  description: string;
  merchant: string;
  tags: string[];
  occurredAt: string;
  categoryId: Category;
  note: string;
  source: string;
}

interface ChatMessage {
  role: "user" | "assistant";
  content: string;
  thinking?: string;
  images?: string[];
  toolResults?: Array<{ tool: string; success: boolean; summary: string }>;
}

const API_BASE = import.meta.env.VITE_API_BASE_URL ?? "/api";

const App = () => {
  const [activeTab, setActiveTab] = useState<Tab>("home");
  const [authMode, setAuthMode] = useState<"login" | "register">("login");
  const [accessToken, setAccessToken] = useState<string | null>(null);
  const [refreshToken, setRefreshToken] = useState<string | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [authError, setAuthError] = useState("");

  const [showThinking, setShowThinking] = useState(true);
  const [thinkingBudget, setThinkingBudget] = useState(4096);
  const [providerType, setProviderType] = useState("siliconflow");
  const [baseUrl, setBaseUrl] = useState("https://api.siliconflow.cn/v1");
  const [model, setModel] = useState("Qwen/Qwen3-VL-30B-A3B-Thinking");
  const [apiKey, setApiKey] = useState("");
  const [settingsError, setSettingsError] = useState("");
  const [settingsSuccess, setSettingsSuccess] = useState("");

  const [authLoading, setAuthLoading] = useState(false);
  const [settingsLoading, setSettingsLoading] = useState(false);

  const [messages, setMessages] = useState<ChatMessage[]>(() => {
    const saved = localStorage.getItem("chat_messages");
    return saved ? JSON.parse(saved) : [];
  });
  const [chatInput, setChatInput] = useState("");
  const [chatLoading, setChatLoading] = useState(false);
  const [uploadedImages, setUploadedImages] = useState<File[]>([]);
  const [uploadedImageUrls, setUploadedImageUrls] = useState<string[]>([]);
  const [expandedThinking, setExpandedThinking] = useState<Record<number, boolean>>({});
  const [chatHistory, setChatHistory] = useState<Array<{ id: string; title: string; messages: ChatMessage[]; timestamp: number }>>(() => {
    const saved = localStorage.getItem("chat_history");
    return saved ? JSON.parse(saved) : [];
  });
  const [currentChatId, setCurrentChatId] = useState<string | null>(() => {
    return localStorage.getItem("current_chat_id");
  });
  const [historyPanelOpen, setHistoryPanelOpen] = useState(false);

  // Transaction state
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [transactionLoading, setTransactionLoading] = useState(false);
  const [showAddForm, setShowAddForm] = useState(false);
  const [editingTransaction, setEditingTransaction] = useState<Transaction | null>(null);

  // Form state
  const [formAmount, setFormAmount] = useState("");
  const [formType, setFormType] = useState<"income" | "expense">("expense");
  const [formCategoryId, setFormCategoryId] = useState("");
  const [formDescription, setFormDescription] = useState("");
  const [formMerchant, setFormMerchant] = useState("");
  const [formDate, setFormDate] = useState(new Date().toISOString().split("T")[0]);

  // Stats state
  const [monthlyExpense, setMonthlyExpense] = useState(0);
  const [monthlyIncome, setMonthlyIncome] = useState(0);
  const [transactionCount, setTransactionCount] = useState(0);
  const [todayExpense, setTodayExpense] = useState(0);
  const [weekExpense, setWeekExpense] = useState(0);

  // Analysis state
  const [categoryExpenses, setCategoryExpenses] = useState<Array<{ categoryId: string; categoryName: string; amount: number; count: number }>>([]);
  const [dailyExpenses, setDailyExpenses] = useState<Array<{ date: string; amount: number }>>([]);
  const [avgDailyExpense, setAvgDailyExpense] = useState(0);

  // Filter state
  const [filterCategory, setFilterCategory] = useState("");
  const [filterStartDate, setFilterStartDate] = useState("");
  const [filterEndDate, setFilterEndDate] = useState("");

  const applyUserData = (userData: User) => {
    setUser(userData);
    localStorage.setItem("user", JSON.stringify(userData));
    const settings = userData.settings;
    if (settings) {
      setShowThinking(settings.showThinking ?? true);
      setThinkingBudget(settings.thinkingBudget ?? 4096);
      setProviderType(settings.provider?.providerType ?? "siliconflow");
      setBaseUrl(settings.provider?.baseUrl ?? "https://api.siliconflow.cn/v1");
      setModel(settings.provider?.model ?? "Qwen/Qwen3-VL-30B-A3B-Thinking");
      setApiKey("");
    }
  };

  // Authenticated fetch with auto-refresh
  const authFetch = useCallback(async (url: string, options: RequestInit = {}): Promise<Response> => {
    const token = accessToken || localStorage.getItem("access_token");

    const makeRequest = async (t: string) => {
      return fetch(url, {
        ...options,
        headers: {
          ...options.headers,
          Authorization: `Bearer ${t}`
        }
      });
    };

    if (!token) {
      throw new Error("No access token");
    }

    let response = await makeRequest(token);

    // If 401, try to refresh token
    if (response.status === 401) {
      const storedRefresh = refreshToken || localStorage.getItem("refresh_token");
      if (storedRefresh) {
        try {
          const refreshRes = await fetch(`${API_BASE}/auth/refresh`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ refreshToken: storedRefresh })
          });

          if (refreshRes.ok) {
            const data = await refreshRes.json();
            setAccessToken(data.accessToken);
            setRefreshToken(data.refreshToken);
            localStorage.setItem("access_token", data.accessToken);
            localStorage.setItem("refresh_token", data.refreshToken);
            response = await makeRequest(data.accessToken);
          }
        } catch {
          // Refresh failed
        }
      }
    }

    return response;
  }, [accessToken, refreshToken]);

  const fetchCategories = useCallback(async () => {
    try {
      const response = await authFetch(`${API_BASE}/categories`);
      if (response.ok) {
        const data = await response.json();
        setCategories(data);
      }
    } catch (err) {
      console.error("Failed to fetch categories", err);
    }
  }, [authFetch]);

  const fetchTransactions = useCallback(async () => {
    setTransactionLoading(true);
    try {
      const params = new URLSearchParams();
      if (filterCategory) params.append("categoryId", filterCategory);
      if (filterStartDate) params.append("startDate", filterStartDate);
      if (filterEndDate) params.append("endDate", filterEndDate);

      const response = await authFetch(`${API_BASE}/transactions?${params}`);
      if (response.ok) {
        const data = await response.json();
        setTransactions(data.data);
        setTransactionCount(data.pagination.total);
      }
    } catch (err) {
      console.error("Failed to fetch transactions", err);
    } finally {
      setTransactionLoading(false);
    }
  }, [authFetch, filterCategory, filterStartDate, filterEndDate]);

  const fetchStats = useCallback(async () => {
    try {
      const now = new Date();
      const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1).toISOString();
      const endOfMonth = new Date(now.getFullYear(), now.getMonth() + 1, 0, 23, 59, 59).toISOString();

      // Fetch expense
      const expenseRes = await authFetch(`${API_BASE}/transactions/aggregate`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          startDate: startOfMonth,
          endDate: endOfMonth,
          type: "expense",
          operation: "sum"
        })
      });
      if (expenseRes.ok) {
        const data = await expenseRes.json();
        setMonthlyExpense(data.data.total || 0);
      }

      // Fetch income
      const incomeRes = await authFetch(`${API_BASE}/transactions/aggregate`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          startDate: startOfMonth,
          endDate: endOfMonth,
          type: "income",
          operation: "sum"
        })
      });
      if (incomeRes.ok) {
        const data = await incomeRes.json();
        setMonthlyIncome(data.data.total || 0);
      }

      // Fetch today's expense
      const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).toISOString();
      const todayEnd = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59).toISOString();
      const todayRes = await authFetch(`${API_BASE}/transactions/aggregate`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          startDate: todayStart,
          endDate: todayEnd,
          type: "expense",
          operation: "sum"
        })
      });
      if (todayRes.ok) {
        const data = await todayRes.json();
        setTodayExpense(data.data.total || 0);
      }

      // Fetch this week's expense (Monday to Sunday)
      const dayOfWeek = now.getDay();
      const mondayOffset = dayOfWeek === 0 ? -6 : 1 - dayOfWeek;
      const weekStart = new Date(now.getFullYear(), now.getMonth(), now.getDate() + mondayOffset).toISOString();
      const weekEnd = new Date(now.getFullYear(), now.getMonth(), now.getDate() + mondayOffset + 6, 23, 59, 59).toISOString();
      const weekRes = await authFetch(`${API_BASE}/transactions/aggregate`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          startDate: weekStart,
          endDate: weekEnd,
          type: "expense",
          operation: "sum"
        })
      });
      if (weekRes.ok) {
        const data = await weekRes.json();
        setWeekExpense(data.data.total || 0);
      }
    } catch (err) {
      console.error("Failed to fetch stats", err);
    }
  }, [authFetch]);

  // Fetch analysis data (category breakdown, daily expenses)
  const fetchAnalysis = useCallback(async () => {
    try {
      const now = new Date();
      const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1).toISOString();
      const endOfMonth = new Date(now.getFullYear(), now.getMonth() + 1, 0, 23, 59, 59).toISOString();

      // Fetch category-wise expenses
      const categoryRes = await authFetch(`${API_BASE}/transactions/aggregate`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          startDate: startOfMonth,
          endDate: endOfMonth,
          type: "expense",
          groupBy: "category",
          operation: "sum"
        })
      });
      if (categoryRes.ok) {
        const data = await categoryRes.json();
        const groups = data.data.groups || [];
        setCategoryExpenses(groups.map((g: { label: string; value: number; count: number; _id?: string }) => ({
          categoryId: g._id || "",
          categoryName: g.label,
          amount: g.value,
          count: g.count
        })));
      }

      // Fetch daily expenses for trend
      const dailyRes = await authFetch(`${API_BASE}/transactions/aggregate`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          startDate: startOfMonth,
          endDate: endOfMonth,
          type: "expense",
          groupBy: "day",
          operation: "sum"
        })
      });
      if (dailyRes.ok) {
        const data = await dailyRes.json();
        const groups = (data.data.groups || []).filter((g: { label: string }) => g.label);
        setDailyExpenses(groups.map((g: { label: string; value: number }) => ({
          date: g.label,
          amount: g.value
        })));

        // Calculate average daily expense
        const dayOfMonth = now.getDate();
        const totalExpense = groups.reduce((sum: number, g: { value: number }) => sum + g.value, 0);
        setAvgDailyExpense(dayOfMonth > 0 ? totalExpense / dayOfMonth : 0);
      }
    } catch (err) {
      console.error("Failed to fetch analysis", err);
    }
  }, [authFetch]);

  // Set default category when categories are loaded
  useEffect(() => {
    if (categories.length > 0 && !formCategoryId) {
      setFormCategoryId(categories[0]._id);
    }
  }, [categories, formCategoryId]);

  useEffect(() => {
    const storedAccess = localStorage.getItem("access_token");
    const storedRefresh = localStorage.getItem("refresh_token");
    const storedUser = localStorage.getItem("user");

    if (storedAccess && storedRefresh) {
      setAccessToken(storedAccess);
      setRefreshToken(storedRefresh);
      if (storedUser) {
        const userData = JSON.parse(storedUser) as User;
        applyUserData(userData);
      }
    }
  }, []);

  // Load data when access token is available
  useEffect(() => {
    if (accessToken) {
      // Use a flag to prevent duplicate calls
      let cancelled = false;

      const loadData = async () => {
        if (cancelled) return;
        await Promise.all([
          fetchCategories(),
          fetchTransactions(),
          fetchStats(),
          fetchAnalysis()
        ]);
      };

      loadData();

      return () => {
        cancelled = true;
      };
    }
  }, [accessToken]); // Only depend on accessToken, not the functions

  // Reload transactions when filters change
  useEffect(() => {
    if (accessToken && (filterCategory || filterStartDate || filterEndDate)) {
      fetchTransactions();
    }
  }, [filterCategory, filterStartDate, filterEndDate]); // eslint-disable-line react-hooks/exhaustive-deps

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError("");
    setAuthLoading(true);

    try {
      const response = await fetch(`${API_BASE}/auth/register`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password })
      });

      if (!response.ok) {
        const error = await response.json();
        throw new Error(error.message || "Registration failed");
      }

      const data = await response.json();
      setAccessToken(data.accessToken);
      setRefreshToken(data.refreshToken);
      localStorage.setItem("access_token", data.accessToken);
      localStorage.setItem("refresh_token", data.refreshToken);
      applyUserData(data.user);

      setEmail("");
      setPassword("");
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : "Registration failed");
    } finally {
      setAuthLoading(false);
    }
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError("");
    setAuthLoading(true);

    try {
      const response = await fetch(`${API_BASE}/auth/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password })
      });

      if (!response.ok) {
        const error = await response.json();
        throw new Error(error.message || "Login failed");
      }

      const data = await response.json();
      setAccessToken(data.accessToken);
      setRefreshToken(data.refreshToken);
      localStorage.setItem("access_token", data.accessToken);
      localStorage.setItem("refresh_token", data.refreshToken);
      applyUserData(data.user);

      setEmail("");
      setPassword("");
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : "Login failed");
    } finally {
      setAuthLoading(false);
    }
  };

  const handleLogout = async () => {
    try {
      if (refreshToken) {
        await fetch(`${API_BASE}/auth/logout`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ refreshToken })
        });
      }
    } catch (err) {
      console.error("Logout failed", err);
    } finally {
      setAccessToken(null);
      setRefreshToken(null);
      setUser(null);
      setEmail("");
      setPassword("");
      setTransactions([]);
      setCategories([]);
      localStorage.removeItem("access_token");
      localStorage.removeItem("refresh_token");
      localStorage.removeItem("user");
    }
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setSettingsError("");
    setSettingsSuccess("");
    setSettingsLoading(true);

    try {
      const updateData: Record<string, unknown> = {
        showThinking,
        thinkingBudget,
        provider: {
          providerType,
          baseUrl,
          model
        }
      };

      if (apiKey) {
        (updateData.provider as Record<string, unknown>).apiKey = apiKey;
      }

      const response = await authFetch(`${API_BASE}/users/me`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json"
        },
        body: JSON.stringify(updateData)
      });

      if (!response.ok) {
        const error = await response.json();
        throw new Error(error.message || "Failed to update settings");
      }

      const updatedUser = (await response.json()) as User;
      applyUserData(updatedUser);
      setSettingsSuccess("设置已保存");
      setTimeout(() => setSettingsSuccess(""), 2000);
    } catch (err) {
      setSettingsError(err instanceof Error ? err.message : "Failed to update settings");
    } finally {
      setSettingsLoading(false);
    }
  };

  const handleCreateTransaction = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!accessToken) return;

    try {
      const response = await authFetch(`${API_BASE}/transactions`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          categoryId: formCategoryId,
          amount: parseFloat(formAmount),
          type: formType,
          description: formDescription,
          merchant: formMerchant,
          occurredAt: new Date(formDate).toISOString()
        })
      });

      if (response.ok) {
        setShowAddForm(false);
        resetForm();
        fetchTransactions();
        fetchStats();
      }
    } catch (err) {
      console.error("Failed to create transaction", err);
    }
  };

  const handleUpdateTransaction = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!accessToken || !editingTransaction) return;

    try {
      const response = await authFetch(`${API_BASE}/transactions/${editingTransaction._id}`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          categoryId: formCategoryId,
          amount: parseFloat(formAmount),
          type: formType,
          description: formDescription,
          merchant: formMerchant,
          occurredAt: new Date(formDate).toISOString()
        })
      });

      if (response.ok) {
        setEditingTransaction(null);
        resetForm();
        fetchTransactions();
        fetchStats();
      }
    } catch (err) {
      console.error("Failed to update transaction", err);
    }
  };

  const handleDeleteTransaction = async (id: string) => {
    if (!accessToken || !confirm("确定删除这条记录吗？")) return;

    try {
      const response = await authFetch(`${API_BASE}/transactions/${id}`, {
        method: "DELETE"
      });

      if (response.ok) {
        fetchTransactions();
        fetchStats();
      }
    } catch (err) {
      console.error("Failed to delete transaction", err);
    }
  };

  const resetForm = () => {
    setFormAmount("");
    setFormType("expense");
    setFormCategoryId(categories[0]?._id || "");
    setFormDescription("");
    setFormMerchant("");
    setFormDate(new Date().toISOString().split("T")[0]);
  };

  const startEditing = (tx: Transaction) => {
    setEditingTransaction(tx);
    setFormAmount(tx.amount.toString());
    setFormType(tx.type);
    setFormCategoryId(tx.categoryId._id);
    setFormDescription(tx.description);
    setFormMerchant(tx.merchant);
    setFormDate(new Date(tx.occurredAt).toISOString().split("T")[0]);
  };

  const handleImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0 || !accessToken) return;

    const file = files[0];
    try {
      const formData = new FormData();
      formData.append("file", file);

      const response = await authFetch(`${API_BASE}/uploads`, {
        method: "POST",
        body: formData
      });

      if (response.ok) {
        const data = await response.json();
        setUploadedImages((prev) => [...prev, file]);
        setUploadedImageUrls((prev) => [...prev, `${API_BASE}${data.url}`]);
      }
    } catch (err) {
      console.error("Image upload failed", err);
    }
  };

  const handleDeleteImage = (index: number) => {
    setUploadedImages((prev) => prev.filter((_, i) => i !== index));
    setUploadedImageUrls((prev) => prev.filter((_, i) => i !== index));
  };

  const handleSendMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if ((!chatInput.trim() && uploadedImageUrls.length === 0) || !accessToken) return;

    setChatLoading(true);

    const userMessage: ChatMessage = {
      role: "user",
      content: chatInput,
      images: uploadedImageUrls.length > 0 ? [...uploadedImageUrls] : undefined
    };

    setMessages((prev) => [...prev, userMessage]);
    setChatInput("");
    setUploadedImages([]);
    setUploadedImageUrls([]);

    const assistantMessage: ChatMessage = {
      role: "assistant",
      content: "",
      thinking: "",
      toolResults: []
    };
    setMessages((prev) => [...prev, assistantMessage]);
    const messageIndex = messages.length + 1;

    try {
      const requestBody: Record<string, unknown> = {
        messages: [...messages, userMessage].map((m) => ({
          role: m.role,
          content: m.content
        }))
      };

      if (userMessage.images && userMessage.images.length > 0) {
        requestBody.imageUrls = userMessage.images;
      }

      const response = await authFetch(`${API_BASE}/ai/chat`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json"
        },
        body: JSON.stringify(requestBody)
      });

      console.log("Chat response status:", response.status, response.ok);

      if (!response.ok) {
        const errorText = await response.text();
        console.error("Chat response error:", errorText);
        throw new Error(`Chat request failed: ${response.status}`);
      }

      const reader = response.body?.getReader();
      const decoder = new TextDecoder();

      if (reader) {
        let buffer = "";
        let currentThinking = "";
        let currentContent = "";
        const toolResults: Array<{ tool: string; success: boolean; summary: string }> = [];

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;

          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split("\n");
          buffer = lines.pop() || "";

          for (let i = 0; i < lines.length; i++) {
            const line = lines[i];
            if (line.startsWith("event: ")) {
              const eventType = line.slice(7).trim();
              const dataLine = lines[i + 1];

              console.log("SSE event:", eventType, dataLine?.substring(0, 100));

              if (dataLine?.startsWith("data: ")) {
                try {
                  const data = JSON.parse(dataLine.slice(6));

                  if (eventType === "thinking" && data.delta?.reasoning_content) {
                    currentThinking += data.delta.reasoning_content;
                    setMessages((prev) => {
                      const newMessages = [...prev];
                      if (newMessages[messageIndex]) {
                        newMessages[messageIndex] = {
                          ...newMessages[messageIndex],
                          thinking: currentThinking
                        };
                      }
                      return newMessages;
                    });
                  } else if (eventType === "content" && data.delta?.content) {
                    currentContent += data.delta.content;
                    setMessages((prev) => {
                      const newMessages = [...prev];
                      if (newMessages[messageIndex]) {
                        newMessages[messageIndex] = {
                          ...newMessages[messageIndex],
                          content: currentContent
                        };
                      }
                      return newMessages;
                    });
                  } else if (eventType === "tool_result") {
                    toolResults.push({
                      tool: data.tool,
                      success: data.success,
                      summary: data.summary
                    });
                    setMessages((prev) => {
                      const newMessages = [...prev];
                      if (newMessages[messageIndex]) {
                        newMessages[messageIndex] = {
                          ...newMessages[messageIndex],
                          toolResults: [...toolResults]
                        };
                      }
                      return newMessages;
                    });
                  } else if (eventType === "done") {
                    // Refresh data after AI operations
                    fetchTransactions();
                    fetchStats();
                  } else if (eventType === "error") {
                    // Handle error from backend
                    console.error("Backend error:", data.message);
                    currentContent = data.message || "API 调用失败";
                    setMessages((prev) => {
                      const newMessages = [...prev];
                      if (newMessages[messageIndex]) {
                        newMessages[messageIndex] = {
                          ...newMessages[messageIndex],
                          content: currentContent
                        };
                      }
                      return newMessages;
                    });
                  }
                } catch (parseErr) {
                  console.warn("SSE parse error:", parseErr, "line:", line);
                }
              }
            }
          }
        }

        // Check if stream ended without content
        if (!currentContent && !currentThinking) {
          console.warn("Stream ended without content or thinking");
          setMessages((prev) => {
            const newMessages = [...prev];
            if (newMessages[messageIndex] && !newMessages[messageIndex].content) {
              newMessages[messageIndex].content = "AI 未返回响应，请重试。";
            }
            return newMessages;
          });
        }
      }
    } catch (err) {
      console.error("Chat failed", err);
      console.error("Error details:", {
        name: err instanceof Error ? err.name : "Unknown",
        message: err instanceof Error ? err.message : String(err),
        stack: err instanceof Error ? err.stack : undefined
      });
      setMessages((prev) => {
        const newMessages = [...prev];
        if (newMessages[messageIndex]) {
          const errorMsg = err instanceof Error ? err.message : String(err);
          newMessages[messageIndex].content = errorMsg.includes("Chat request failed")
            ? "请求失败，请检查网络连接或 API 设置。"
            : `抱歉，出现了问题：${errorMsg}`;
        }
        return newMessages;
      });
    } finally {
      setChatLoading(false);
    }
  };

  // Save messages to localStorage when they change
  useEffect(() => {
    localStorage.setItem("chat_messages", JSON.stringify(messages));
    // Auto-save current chat to history if there are messages
    if (messages.length > 0 && currentChatId) {
      const title = messages[0]?.content?.slice(0, 30) || "新对话";
      setChatHistory(prev => {
        const existing = prev.findIndex(h => h.id === currentChatId);
        const updated = {
          id: currentChatId,
          title,
          messages,
          timestamp: Date.now()
        };
        if (existing >= 0) {
          const newHistory = [...prev];
          newHistory[existing] = updated;
          localStorage.setItem("chat_history", JSON.stringify(newHistory));
          return newHistory;
        } else {
          const newHistory = [updated, ...prev].slice(0, 20); // Keep last 20 chats
          localStorage.setItem("chat_history", JSON.stringify(newHistory));
          return newHistory;
        }
      });
    }
  }, [messages, currentChatId]);

  // Create new chat
  const handleNewChat = () => {
    const newId = Date.now().toString();
    setCurrentChatId(newId);
    localStorage.setItem("current_chat_id", newId);
    setMessages([]);
    setExpandedThinking({});
  };

  // Load a chat from history
  const loadChat = (chatId: string) => {
    const chat = chatHistory.find(h => h.id === chatId);
    if (chat) {
      setCurrentChatId(chatId);
      localStorage.setItem("current_chat_id", chatId);
      setMessages(chat.messages);
      setExpandedThinking({});
    }
  };

  // Delete a chat from history
  const deleteChat = (chatId: string, e: React.MouseEvent) => {
    e.stopPropagation();
    setChatHistory(prev => {
      const newHistory = prev.filter(h => h.id !== chatId);
      localStorage.setItem("chat_history", JSON.stringify(newHistory));
      return newHistory;
    });
    if (currentChatId === chatId) {
      handleNewChat();
    }
  };

  // Export transactions to JSON file
  const handleExportTransactions = async () => {
    console.log("Export started");
    try {
      // Fetch all transactions using pagination (API max limit is 100)
      const allTransactions: Transaction[] = [];
      let page = 1;
      let hasMore = true;

      while (hasMore) {
        const response = await authFetch(`${API_BASE}/transactions?limit=100&page=${page}`);
        console.log(`Export page ${page} response:`, response.status);
        if (!response.ok) {
          throw new Error(`Request failed: ${response.status}`);
        }
        const data = await response.json();
        const pageTransactions = data.data || [];
        allTransactions.push(...pageTransactions);

        // Check if there are more pages
        hasMore = pageTransactions.length === 100 && page < data.pagination?.totalPages;
        page++;
      }

      console.log("Export total count:", allTransactions.length);
      const exportData = {
        exportDate: new Date().toISOString(),
        version: "1.0",
        transactions: allTransactions.map((t: Transaction) => ({
          amount: t.amount,
          type: t.type,
          description: t.description || "",
          merchant: t.merchant || "",
          tags: t.tags || [],
          occurredAt: t.occurredAt,
          categoryName: t.categoryId?.name || "",
          note: t.note || "",
          source: t.source || ""
        }))
      };
      const jsonStr = JSON.stringify(exportData, null, 2);
      const blob = new Blob([jsonStr], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `ledger-export-${new Date().toISOString().split("T")[0]}.json`;
      a.style.display = "none";
      document.body.appendChild(a);
      a.click();
      setTimeout(() => {
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
      }, 100);
      setSettingsSuccess("导出成功！");
      setTimeout(() => setSettingsSuccess(""), 3000);
    } catch (err) {
      console.error("Export failed", err);
      setSettingsError("导出失败: " + (err instanceof Error ? err.message : "未知错误"));
      setTimeout(() => setSettingsError(""), 3000);
    }
  };

  // Import transactions from JSON file
  const handleImportTransactions = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    try {
      const text = await file.text();
      const importData = JSON.parse(text);

      if (!importData.transactions || !Array.isArray(importData.transactions)) {
        throw new Error("Invalid file format");
      }

      let imported = 0;
      let failed = 0;

      for (const t of importData.transactions) {
        // Find category by name or use default
        let categoryId = categories.find(c => c.name === t.categoryName)?._id;
        if (!categoryId) {
          categoryId = categories.find(c => c.name === "其他")?._id || categories[0]?._id;
        }

        if (!categoryId) {
          failed++;
          continue;
        }

        try {
          const response = await authFetch(`${API_BASE}/transactions`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              amount: t.amount,
              type: t.type || "expense",
              description: t.description || "",
              merchant: t.merchant || "",
              tags: t.tags || [],
              occurredAt: t.occurredAt || new Date().toISOString(),
              categoryId,
              note: t.note || "",
              source: "import"
            })
          });
          if (response.ok) {
            imported++;
          } else {
            failed++;
          }
        } catch {
          failed++;
        }
      }

      // Refresh transactions list
      await fetchTransactions();
      await fetchStats();

      setSettingsSuccess(`导入完成！成功 ${imported} 条，失败 ${failed} 条`);
      setTimeout(() => setSettingsSuccess(""), 5000);
    } catch (err) {
      console.error("Import failed", err);
      setSettingsError("导入失败：文件格式错误");
      setTimeout(() => setSettingsError(""), 3000);
    }

    // Reset file input
    e.target.value = "";
  };

  // Clear all transactions
  const handleClearData = async () => {
    if (!confirm("确定要清空所有记账数据吗？此操作不可恢复！")) {
      return;
    }

    try {
      // Get all transactions using pagination and delete them
      let deleted = 0;
      let hasMore = true;

      while (hasMore) {
        const response = await authFetch(`${API_BASE}/transactions?limit=100&page=1`);
        if (!response.ok) break;

        const data = await response.json();
        const transactions = data.data || [];

        if (transactions.length === 0) {
          hasMore = false;
          break;
        }

        for (const t of transactions) {
          try {
            const delRes = await authFetch(`${API_BASE}/transactions/${t._id}`, {
              method: "DELETE"
            });
            if (delRes.ok) deleted++;
          } catch {
            // ignore
          }
        }
      }

      await fetchTransactions();
      await fetchStats();
      await fetchAnalysis();
      setSettingsSuccess(`已清空 ${deleted} 条记账数据`);
      setTimeout(() => setSettingsSuccess(""), 3000);
    } catch (err) {
      console.error("Clear data failed", err);
      setSettingsError("清空数据失败");
      setTimeout(() => setSettingsError(""), 3000);
    }
  };

  // Initialize chat ID if not exists
  useEffect(() => {
    if (!currentChatId) {
      const newId = Date.now().toString();
      setCurrentChatId(newId);
      localStorage.setItem("current_chat_id", newId);
    }
  }, [currentChatId]);

  const toggleThinking = (idx: number) => {
    setExpandedThinking((prev) => ({
      ...prev,
      [idx]: !prev[idx]
    }));
  };

  const formatDate = (dateStr: string) => {
    const date = new Date(dateStr);
    return `${date.getMonth() + 1}/${date.getDate()}`;
  };

  const formatCurrency = (amount: number) => {
    return `¥${amount.toFixed(2)}`;
  };

  return (
    <div className="app-container">

      <div className="tab-content">
        {activeTab === "home" && (
          <div className="content-section home">
            <h2>首页</h2>
            <p className="subtitle">Your financial overview</p>

            {!accessToken ? (
              <div className="login-prompt glass-card">
                <p>请先登录以查看您的财务数据</p>
                <button className="submit-btn" onClick={() => setActiveTab("profile")}>
                  前往登录
                </button>
              </div>
            ) : (
              <>
                <div className="card-grid">
                  <div className="glass-card">
                    <div className="card-icon">
                      <div className="icon-circle expense">↓</div>
                    </div>
                    <div className="card-label">本月支出</div>
                    <div className="card-value">{formatCurrency(monthlyExpense)}</div>
                  </div>
                  <div className="glass-card">
                    <div className="card-icon">
                      <div className="icon-circle income">↑</div>
                    </div>
                    <div className="card-label">本月收入</div>
                    <div className="card-value">{formatCurrency(monthlyIncome)}</div>
                  </div>
                  <div className="glass-card">
                    <div className="card-icon">
                      <div className="icon-circle today">📅</div>
                    </div>
                    <div className="card-label">今日支出</div>
                    <div className="card-value">{formatCurrency(todayExpense)}</div>
                  </div>
                  <div className="glass-card">
                    <div className="card-icon">
                      <div className="icon-circle week">📆</div>
                    </div>
                    <div className="card-label">本周支出</div>
                    <div className="card-value">{formatCurrency(weekExpense)}</div>
                  </div>
                  <div className="glass-card">
                    <div className="card-icon">
                      <div className="icon-circle">📊</div>
                    </div>
                    <div className="card-label">记账笔数</div>
                    <div className="card-value">{transactionCount}</div>
                  </div>
                  <div className="glass-card">
                    <div className="card-icon">
                      <div className="icon-circle">💰</div>
                    </div>
                    <div className="card-label">结余</div>
                    <div className="card-value">{formatCurrency(monthlyIncome - monthlyExpense)}</div>
                  </div>
                </div>

                <div className="section-header">
                  <h3>最近交易</h3>
                  <button className="add-btn" onClick={() => setShowAddForm(true)}>
                    + 添加
                  </button>
                </div>

                <div className="filter-bar">
                  <select
                    value={filterCategory}
                    onChange={(e) => setFilterCategory(e.target.value)}
                    className="filter-select"
                  >
                    <option value="">全部分类</option>
                    {categories.map((cat) => (
                      <option key={cat._id} value={cat._id}>
                        {cat.icon} {cat.name}
                      </option>
                    ))}
                  </select>
                  <input
                    type="date"
                    value={filterStartDate}
                    onChange={(e) => setFilterStartDate(e.target.value)}
                    className="filter-date"
                    placeholder="开始日期"
                  />
                  <input
                    type="date"
                    value={filterEndDate}
                    onChange={(e) => setFilterEndDate(e.target.value)}
                    className="filter-date"
                    placeholder="结束日期"
                  />
                </div>

                {transactionLoading ? (
                  <div className="loading">加载中...</div>
                ) : (
                  <div className="transaction-list">
                    {transactions.length === 0 ? (
                      <div className="empty-state">
                        <p>暂无交易记录</p>
                        <p className="hint">点击上方"添加"按钮或使用 AI 对话记账</p>
                      </div>
                    ) : (
                      transactions.map((tx) => (
                        <div key={tx._id} className="transaction-item glass-card">
                          <div className="tx-icon" style={{ backgroundColor: tx.categoryId?.color || "#6366f1" }}>
                            {tx.categoryId?.icon || "📁"}
                          </div>
                          <div className="tx-info">
                            <div className="tx-title">
                              {tx.description || tx.merchant || tx.categoryId?.name || "未分类"}
                            </div>
                            <div className="tx-meta">
                              {tx.categoryId?.name} · {formatDate(tx.occurredAt)}
                              {tx.source !== "manual" && (
                                <span className="tx-source">{tx.source}</span>
                              )}
                            </div>
                          </div>
                          <div className={`tx-amount ${tx.type}`}>
                            {tx.type === "income" ? "+" : "-"}
                            {formatCurrency(tx.amount)}
                          </div>
                          <div className="tx-actions">
                            <button className="tx-btn edit" onClick={() => startEditing(tx)}>
                              编辑
                            </button>
                            <button className="tx-btn delete" onClick={() => handleDeleteTransaction(tx._id)}>
                              删除
                            </button>
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                )}

                {/* Add/Edit Form Modal */}
                {(showAddForm || editingTransaction) && (
                  <div className="modal-overlay" onClick={() => { setShowAddForm(false); setEditingTransaction(null); resetForm(); }}>
                    <div className="modal-content glass-card" onClick={(e) => e.stopPropagation()}>
                      <h3>{editingTransaction ? "编辑交易" : "添加交易"}</h3>
                      <form onSubmit={editingTransaction ? handleUpdateTransaction : handleCreateTransaction}>
                        <div className="form-group">
                          <label>类型</label>
                          <div className="type-toggle">
                            <button
                              type="button"
                              className={`type-btn ${formType === "expense" ? "active" : ""}`}
                              onClick={() => setFormType("expense")}
                            >
                              支出
                            </button>
                            <button
                              type="button"
                              className={`type-btn ${formType === "income" ? "active" : ""}`}
                              onClick={() => setFormType("income")}
                            >
                              收入
                            </button>
                          </div>
                        </div>

                        <div className="form-group">
                          <label>金额</label>
                          <input
                            type="number"
                            value={formAmount}
                            onChange={(e) => setFormAmount(e.target.value)}
                            className="form-input"
                            placeholder="0.00"
                            step="0.01"
                            required
                          />
                        </div>

                        <div className="form-group">
                          <label>分类</label>
                          <select
                            value={formCategoryId}
                            onChange={(e) => setFormCategoryId(e.target.value)}
                            className="form-input"
                            required
                          >
                            {categories.map((cat) => (
                              <option key={cat._id} value={cat._id}>
                                {cat.icon} {cat.name}
                              </option>
                            ))}
                          </select>
                        </div>

                        <div className="form-group">
                          <label>描述</label>
                          <input
                            type="text"
                            value={formDescription}
                            onChange={(e) => setFormDescription(e.target.value)}
                            className="form-input"
                            placeholder="描述（可选）"
                          />
                        </div>

                        <div className="form-group">
                          <label>商家</label>
                          <input
                            type="text"
                            value={formMerchant}
                            onChange={(e) => setFormMerchant(e.target.value)}
                            className="form-input"
                            placeholder="商家（可选）"
                          />
                        </div>

                        <div className="form-group">
                          <label>日期</label>
                          <input
                            type="date"
                            value={formDate}
                            onChange={(e) => setFormDate(e.target.value)}
                            className="form-input"
                            required
                          />
                        </div>

                        <div className="button-group">
                          <button type="submit" className="submit-btn">
                            {editingTransaction ? "保存" : "添加"}
                          </button>
                          <button
                            type="button"
                            className="cancel-btn"
                            onClick={() => { setShowAddForm(false); setEditingTransaction(null); resetForm(); }}
                          >
                            取消
                          </button>
                        </div>
                      </form>
                    </div>
                  </div>
                )}
              </>
            )}
          </div>
        )}

        {activeTab === "chat" && (
          <div className="content-section chat">
            <div className="chat-header">
              <div className="chat-header-left">
                <h2>AI 助手</h2>
                <p className="subtitle">智能记账对话</p>
              </div>
              {accessToken && (
                <button className="new-chat-btn" onClick={handleNewChat}>
                  + 新对话
                </button>
              )}
            </div>

            {!accessToken ? (
              <div className="login-prompt glass-card">
                <p>请先登录以使用 AI 助手</p>
                <button className="submit-btn" onClick={() => setActiveTab("profile")}>
                  前往登录
                </button>
              </div>
            ) : (
              <div className="chat-layout">
                {/* Toggle Button for History Panel */}
                <button
                  className={`history-toggle-btn ${historyPanelOpen ? 'open' : ''}`}
                  onClick={() => setHistoryPanelOpen(!historyPanelOpen)}
                  title={historyPanelOpen ? "关闭历史" : "打开历史"}
                >
                  {historyPanelOpen ? '◀' : '▶'}
                </button>

                {/* Chat History Sidebar */}
                <div className={`chat-history-panel glass-card ${historyPanelOpen ? 'open' : ''}`}>
                  <h4>历史对话</h4>
                  <div className="chat-history-list">
                    {chatHistory.length === 0 ? (
                      <p className="no-history">暂无历史记录</p>
                    ) : (
                      chatHistory.map(chat => (
                        <div
                          key={chat.id}
                          className={`chat-history-item ${currentChatId === chat.id ? 'active' : ''}`}
                          onClick={() => { loadChat(chat.id); setHistoryPanelOpen(false); }}
                        >
                          <div className="history-title">{chat.title || "新对话"}</div>
                          <div className="history-meta">
                            <span className="history-date">
                              {new Date(chat.timestamp).toLocaleDateString()}
                            </span>
                            <button
                              className="history-delete"
                              onClick={(e) => deleteChat(chat.id, e)}
                              title="删除"
                            >
                              ×
                            </button>
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                </div>

                {/* Main Chat Area */}
                <div className="chat-container">
                <div className="chat-messages">
                  {messages.length === 0 && (
                    <div className="chat-bubble ai">
                      <div className="bubble-avatar">AI</div>
                      <div className="bubble-content">
                        你好！我是你的智能记账助手。你可以：
                        <ul>
                          <li>说"帮我记一笔午餐 35 元"来快速记账</li>
                          <li>问"这个月餐饮花了多少"来查询统计</li>
                          <li>上传小票图片自动识别</li>
                        </ul>
                        {!user?.settings?.provider?.hasApiKey && (
                          <p className="warning">请先在"我的"页面设置 API Key</p>
                        )}
                      </div>
                    </div>
                  )}

                  {messages.map((message, index) => (
                    <div key={index} className={`chat-bubble ${message.role}`}>
                      {message.role === "assistant" && <div className="bubble-avatar">AI</div>}
                      <div className="message-content">
                        {message.images && message.images.length > 0 && (
                          <div className="message-images">
                            {message.images.map((img, imgIndex) => (
                              <img key={imgIndex} src={img} alt="Uploaded" className="message-image" />
                            ))}
                          </div>
                        )}

                        {message.thinking && showThinking && (
                          <div className="thinking-container">
                            <button
                              className="thinking-toggle"
                              onClick={() => toggleThinking(index)}
                              type="button"
                            >
                              {expandedThinking[index] ? "▼ 隐藏思考过程" : "▶ 查看思考过程"}
                            </button>
                            {expandedThinking[index] && (
                              <div className="thinking-content">{message.thinking}</div>
                            )}
                          </div>
                        )}

                        {message.toolResults && message.toolResults.length > 0 && (
                          <div className="tool-results">
                            {message.toolResults.map((tr, trIdx) => (
                              <div key={trIdx} className={`tool-result ${tr.success ? "success" : "error"}`}>
                                {tr.success ? "✓" : "✗"} {tr.summary}
                              </div>
                            ))}
                          </div>
                        )}

                        {message.content && <div className="bubble-content">{message.content}</div>}
                      </div>
                    </div>
                  ))}
                </div>

                <form className="chat-form" onSubmit={handleSendMessage}>
                  {uploadedImages.length > 0 && (
                    <div className="uploaded-images">
                      {uploadedImages.map((file, index) => (
                        <div key={index} className="uploaded-image">
                          <img src={URL.createObjectURL(file)} alt="Preview" />
                          <button type="button" className="delete-image" onClick={() => handleDeleteImage(index)}>
                            ×
                          </button>
                        </div>
                      ))}
                    </div>
                  )}

                  <div className="chat-input-container">
                    <label className="image-upload-btn">
                      <input
                        type="file"
                        accept="image/*"
                        onChange={handleImageUpload}
                        disabled={chatLoading}
                      />
                      📷
                    </label>
                    <input
                      type="text"
                      value={chatInput}
                      onChange={(e) => setChatInput(e.target.value)}
                      className="chat-input"
                      placeholder="记一笔午餐 35 元..."
                      disabled={chatLoading}
                    />
                    <button
                      type="submit"
                      className="send-btn"
                      disabled={chatLoading || (!chatInput.trim() && uploadedImageUrls.length === 0)}
                    >
                      {chatLoading ? "..." : "发送"}
                    </button>
                  </div>
                </form>
              </div>
              </div>
            )}
          </div>
        )}

        {activeTab === "analysis" && (
          <div className="content-section analysis">
            <h2>分析</h2>
            <p className="subtitle">Smart breakdown</p>

            {!accessToken ? (
              <div className="login-prompt glass-card">
                <p>请先登录以查看分析</p>
                <button className="submit-btn" onClick={() => setActiveTab("profile")}>
                  前往登录
                </button>
              </div>
            ) : (
              <>
                <div className="analysis-summary glass-card">
                  <h3>本月概览</h3>
                  <div className="summary-grid">
                    <div className="summary-item">
                      <span className="label">总支出</span>
                      <span className="value expense">{formatCurrency(monthlyExpense)}</span>
                    </div>
                    <div className="summary-item">
                      <span className="label">总收入</span>
                      <span className="value income">{formatCurrency(monthlyIncome)}</span>
                    </div>
                    <div className="summary-item">
                      <span className="label">结余</span>
                      <span className={`value ${monthlyIncome - monthlyExpense >= 0 ? "income" : "expense"}`}>
                        {formatCurrency(monthlyIncome - monthlyExpense)}
                      </span>
                    </div>
                    <div className="summary-item">
                      <span className="label">日均支出</span>
                      <span className="value">{formatCurrency(avgDailyExpense)}</span>
                    </div>
                  </div>
                </div>

                <div className="category-breakdown glass-card">
                  <h3>分类支出排行</h3>
                  {categoryExpenses.length > 0 ? (
                    <div className="category-bars">
                      {[...categoryExpenses]
                        .sort((a, b) => b.amount - a.amount)
                        .slice(0, 6)
                        .map((catExp, index) => {
                          const maxAmount = Math.max(...categoryExpenses.map(c => c.amount)) || 1;
                          const percentage = (catExp.amount / maxAmount) * 100;
                          const category = categories.find(c => c.name === catExp.categoryName);
                          return (
                            <div key={catExp.categoryId || index} className="category-bar-item">
                              <div className="cat-label">
                                <span className="cat-icon">{category?.icon || "📦"}</span>
                                <span>{catExp.categoryName}</span>
                              </div>
                              <div className="cat-bar">
                                <div
                                  className="cat-bar-fill"
                                  style={{
                                    backgroundColor: category?.color || "#6366f1",
                                    width: `${percentage}%`
                                  }}
                                ></div>
                              </div>
                              <div className="cat-amount">
                                <span>{formatCurrency(catExp.amount)}</span>
                                <span className="cat-count">({catExp.count}笔)</span>
                              </div>
                            </div>
                          );
                        })}
                    </div>
                  ) : (
                    <p className="no-data">暂无支出数据</p>
                  )}
                </div>

                <div className="daily-trend glass-card">
                  <h3>每日支出趋势</h3>
                  {dailyExpenses.length > 0 ? (
                    <div className="trend-chart">
                      <div className="trend-bars">
                        {dailyExpenses.slice(-14).map((day, index) => {
                          const maxAmount = Math.max(...dailyExpenses.map(d => d.amount)) || 1;
                          const height = (day.amount / maxAmount) * 100;
                          const dateStr = day.date || "";
                          const dayNum = dateStr.split("-")[2] || "";
                          return (
                            <div key={day.date || index} className="trend-bar-container">
                              <span className="trend-amount">¥{day.amount.toFixed(0)}</span>
                              <div
                                className="trend-bar"
                                style={{ height: `${Math.max(height, 5)}%` }}
                                title={`${dateStr}: ${formatCurrency(day.amount)}`}
                              ></div>
                              <span className="trend-date">{dayNum}</span>
                            </div>
                          );
                        })}
                      </div>
                      <div className="trend-summary">
                        <span>最近{Math.min(dailyExpenses.length, 14)}天趋势</span>
                      </div>
                    </div>
                  ) : (
                    <p className="no-data">暂无趋势数据</p>
                  )}
                </div>

                <div className="analysis-tips glass-card">
                  <h3>智能分析</h3>
                  <p className="hint">使用 AI 对话获取更详细的分析报告：</p>
                  <div className="tip-examples">
                    <span className="tip-tag" onClick={() => { setActiveTab("chat"); setChatInput("分析我这个月的支出"); }}>"分析我这个月的支出"</span>
                    <span className="tip-tag" onClick={() => { setActiveTab("chat"); setChatInput("我哪个分类花钱最多"); }}>"我哪个分类花钱最多"</span>
                    <span className="tip-tag" onClick={() => { setActiveTab("chat"); setChatInput("对比上周和这周的消费"); }}>"对比上周和这周的消费"</span>
                  </div>
                </div>
              </>
            )}
          </div>
        )}

        {activeTab === "profile" && (
          <div className="content-section profile">
            <h2>我的</h2>
            <p className="subtitle">{user ? user.email : "设置与偏好"}</p>

            {!accessToken ? (
              <div className="auth-container">
                <div className="auth-toggle">
                  <button
                    className={`auth-toggle-btn ${authMode === "login" ? "active" : ""}`}
                    onClick={() => { setAuthMode("login"); setAuthError(""); }}
                  >
                    登录
                  </button>
                  <button
                    className={`auth-toggle-btn ${authMode === "register" ? "active" : ""}`}
                    onClick={() => { setAuthMode("register"); setAuthError(""); }}
                  >
                    注册
                  </button>
                </div>

                {authError && <div className="error-message">{authError}</div>}

                <form className="auth-form" onSubmit={authMode === "login" ? handleLogin : handleRegister}>
                  <div className="form-group">
                    <label>邮箱</label>
                    <input
                      type="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      required
                      className="form-input"
                      placeholder="输入邮箱"
                    />
                  </div>

                  <div className="form-group">
                    <label>密码</label>
                    <input
                      type="password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      required
                      className="form-input"
                      placeholder="输入密码"
                    />
                  </div>

                  <button type="submit" className="submit-btn" disabled={authLoading}>
                    {authLoading ? "处理中..." : authMode === "login" ? "登录" : "注册"}
                  </button>
                </form>
              </div>
            ) : (
              <div className="user-settings-container">
                <div className="profile-header">
                  <div className="avatar-circle">
                    <span>{user?.email?.charAt(0).toUpperCase()}</span>
                  </div>
                  <h3>{user?.email}</h3>
                  <p className="user-email">个人设置</p>
                </div>

                {settingsSuccess && <div className="success-message">{settingsSuccess}</div>}
                {settingsError && <div className="error-message">{settingsError}</div>}

                <form className="settings-form" onSubmit={handleSaveSettings}>
                  <div className="settings-section">
                    <h4>显示设置</h4>
                    <div className="toggle-item">
                      <span>显示思考过程</span>
                      <label className="toggle-switch">
                        <input
                          type="checkbox"
                          checked={showThinking}
                          onChange={(e) => setShowThinking(e.target.checked)}
                        />
                        <span className="toggle-slider"></span>
                      </label>
                    </div>
                  </div>

                  <div className="settings-section">
                    <h4>AI 配置</h4>
                    <div className="form-group">
                      <label>思考预算</label>
                      <input
                        type="number"
                        value={thinkingBudget}
                        onChange={(e) => setThinkingBudget(Number(e.target.value))}
                        className="form-input"
                        min="256"
                        max="16384"
                      />
                    </div>

                    <div className="form-group">
                      <label>Provider 类型</label>
                      <input
                        type="text"
                        value={providerType}
                        onChange={(e) => setProviderType(e.target.value)}
                        className="form-input"
                        placeholder="siliconflow"
                      />
                    </div>

                    <div className="form-group">
                      <label>Base URL</label>
                      <input
                        type="text"
                        value={baseUrl}
                        onChange={(e) => setBaseUrl(e.target.value)}
                        className="form-input"
                        placeholder="https://api.siliconflow.cn/v1"
                      />
                    </div>

                    <div className="form-group">
                      <label>模型</label>
                      <input
                        type="text"
                        value={model}
                        onChange={(e) => setModel(e.target.value)}
                        className="form-input"
                        placeholder="Qwen/Qwen3-VL-30B-A3B-Thinking"
                      />
                    </div>

                    <div className="form-group">
                      <label>API Key <span className="required">*必填</span></label>
                      <input
                        type="password"
                        value={apiKey}
                        onChange={(e) => setApiKey(e.target.value)}
                        className="form-input"
                        placeholder={user?.settings?.provider?.hasApiKey ? "已设置（留空保持不变）" : "输入 API Key"}
                      />
                      <p className="hint">
                        {user?.settings?.provider?.hasApiKey
                          ? "✓ API Key 已保存。如需更换，请输入新的 Key"
                          : "API Key 会经过 AES-GCM 加密后存储"}
                      </p>
                    </div>
                  </div>

                  <div className="button-group">
                    <button type="submit" className="submit-btn" disabled={settingsLoading}>
                      {settingsLoading ? "保存中..." : "保存设置"}
                    </button>
                    <button type="button" className="logout-btn" onClick={handleLogout}>
                      退出登录
                    </button>
                  </div>
                </form>

                {/* Data Import/Export Section - Outside form */}
                <div className="form-section" style={{ marginTop: "20px" }}>
                  <h4>数据管理</h4>
                  <div className="data-actions">
                    <button
                      type="button"
                      className="export-btn"
                      onClick={handleExportTransactions}
                    >
                      📤 导出
                    </button>
                    <label className="import-btn">
                      📥 导入
                      <input
                        type="file"
                        accept=".json"
                        onChange={handleImportTransactions}
                        style={{ display: "none" }}
                      />
                    </label>
                    <button
                      type="button"
                      className="clear-btn"
                      onClick={handleClearData}
                    >
                      🗑️ 清空
                    </button>
                  </div>
                  <p className="hint">支持 JSON 格式的记账数据导入导出</p>
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      <div className="bottom-nav">
        <button className={`nav-item ${activeTab === "home" ? "active" : ""}`} onClick={() => setActiveTab("home")}>
          <span className="nav-icon">
            <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>
              <polyline points="9 22 9 12 15 12 15 22"/>
            </svg>
          </span>
          <span className="nav-label">首页</span>
        </button>
        <button className={`nav-item ${activeTab === "chat" ? "active" : ""}`} onClick={() => setActiveTab("chat")}>
          <span className="nav-icon">
            <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z"/>
            </svg>
          </span>
          <span className="nav-label">对话</span>
        </button>
        <button className={`nav-item ${activeTab === "analysis" ? "active" : ""}`} onClick={() => setActiveTab("analysis")}>
          <span className="nav-icon">
            <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <line x1="18" y1="20" x2="18" y2="10"/>
              <line x1="12" y1="20" x2="12" y2="4"/>
              <line x1="6" y1="20" x2="6" y2="14"/>
            </svg>
          </span>
          <span className="nav-label">分析</span>
        </button>
        <button className={`nav-item ${activeTab === "profile" ? "active" : ""}`} onClick={() => setActiveTab("profile")}>
          <span className="nav-icon">
            <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/>
              <circle cx="12" cy="7" r="4"/>
            </svg>
          </span>
          <span className="nav-label">我的</span>
        </button>
      </div>
    </div>
  );
};

export default App;
