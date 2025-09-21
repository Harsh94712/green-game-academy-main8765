import React, { createContext, useContext, useState, useEffect } from 'react';
import { useAuth } from './AuthContext';
import { useToast } from '@/hooks/use-toast';
import {
  getDefaultChallenges,
  getDefaultBadges,
  awardPoints,
  awardBadge,
  updateStreak,
  saveQuizResult,
  saveCompletedChallenge,
  getLeaderboard as getFirebaseLeaderboard,
  Challenge,
  Badge,
  UserProfile
} from '@/lib/firebaseServices';

interface GameContextType {
  challenges: Challenge[];
  leaderboard: UserProfile[];
  awardPointsToUser: (points: number, reason: string) => Promise<void>;
  completeChallenge: (challengeId: string) => Promise<void>;
  completeQuiz: (score: number, maxScore: number, category?: string) => Promise<void>;
  refreshChallenges: () => void;
  refreshLeaderboard: () => Promise<void>;
}

const GameContext = createContext<GameContextType | undefined>(undefined);

export const GameProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user, userProfile, isAuthenticated, refreshUserProfile } = useAuth();
  const { toast } = useToast();
  const [challenges, setChallenges] = useState<Challenge[]>([]);
  const [leaderboard, setLeaderboard] = useState<UserProfile[]>([]);

  // Load challenges and leaderboard when authenticated
  useEffect(() => {
    const loadData = async () => {
      if (isAuthenticated && user) {
        // Load challenges with completed status
        const defaultChallenges = getDefaultChallenges().map(c => ({ ...c, completed: false }));
        setChallenges(defaultChallenges);
        
        // Load leaderboard immediately with current user
        if (userProfile) {
          setLeaderboard([userProfile]);
        }
        
        // Then load full leaderboard in background
        try {
          const leaderboardData = await getFirebaseLeaderboard(10);
          setLeaderboard(leaderboardData);
        } catch (error) {
          console.error('Error loading leaderboard:', error);
        }
      }
    };

    loadData();
  }, [isAuthenticated, user, userProfile]);

  const refreshLeaderboard = async () => {
    try {
      const leaderboardData = await getFirebaseLeaderboard(10);
      setLeaderboard(leaderboardData);
    } catch (error) {
      console.error('Error refreshing leaderboard:', error);
      // Use fallback data to prevent empty leaderboard
      if (userProfile) {
        setLeaderboard([userProfile]);
      }
    }
  };

  const awardPointsToUser = async (points: number, reason: string) => {
    // This function is now simplified - direct Firebase calls are used instead
    toast({
      title: `+${points} Points! 🎉`,
      description: reason,
    });
  };

  const completeChallenge = async (challengeId: string) => {
    if (!user) return;
    
    const challenge = challenges.find(c => c.id === challengeId);
    if (!challenge || challenge.completed) return;

    // Mark as completed immediately
    setChallenges(prev => 
      prev.map(c => 
        c.id === challengeId ? { ...c, completed: true } : c
      )
    );

    try {
      await saveCompletedChallenge({
        userId: user.id,
        challengeId: challenge.id,
        points: challenge.points
      });
      
      await awardPoints(user.id, challenge.points);
      await updateStreak(user.id);
      
      // Award badge for challenge completion
      const badges = getDefaultBadges();
      const challengeBadge = badges.find(b => b.id === 'challenge-master');
      if (challengeBadge && userProfile && !userProfile.badges.find(b => b.id === 'challenge-master')) {
        await awardBadge(user.id, { ...challengeBadge, earnedAt: new Date().toISOString() });
        toast({
          title: `Badge Earned! ${challengeBadge.icon}`,
          description: challengeBadge.name,
        });
      }
      
      await refreshUserProfile();
      await refreshLeaderboard();
      
      toast({
        title: `+${challenge.points} Points! 🎉`,
        description: `Completed: ${challenge.title}`,
      });
      
    } catch (error) {
      console.error('Error completing challenge:', error);
    }
  };

  const completeQuiz = async (score: number, maxScore: number, category?: string) => {
    if (!user) return;
    
    const percentage = (score / maxScore) * 100;
    const basePoints = score * 20;
    const bonusPoints = percentage >= 90 ? 50 : percentage >= 70 ? 25 : 0;
    const totalPoints = basePoints + bonusPoints;

    try {
      // Save quiz result to Firebase
      const quizResult = {
        userId: user.id,
        category: category || 'general',
        score,
        maxScore,
        percentage,
        points: totalPoints,
        completedAt: new Date().toISOString()
      };
      
      await saveQuizResult(quizResult);
      
      // Also save to localStorage for immediate display
      const localQuizzes = JSON.parse(localStorage.getItem('recentQuizzes') || '[]');
      localQuizzes.unshift(quizResult);
      localStorage.setItem('recentQuizzes', JSON.stringify(localQuizzes.slice(0, 5)));
      
      // Award points and update user
      await awardPoints(user.id, totalPoints);
      await updateStreak(user.id);
      
      // Award badges for quiz completion
      const badges = getDefaultBadges();
      
      // First quiz badge
      if (!userProfile?.badges || userProfile.badges.length === 0) {
        const firstQuizBadge = badges.find(b => b.id === 'first-quiz');
        if (firstQuizBadge) {
          await awardBadge(user.id, { ...firstQuizBadge, earnedAt: new Date().toISOString() });
          toast({
            title: `Badge Earned! ${firstQuizBadge.icon}`,
            description: firstQuizBadge.name,
          });
        }
      }
      
      // Quiz master badge for every quiz (with unique ID)
      const quizBadge = badges.find(b => b.id === 'quiz-master');
      if (quizBadge) {
        const uniqueBadge = {
          ...quizBadge,
          id: `quiz-master-${Date.now()}`,
          earnedAt: new Date().toISOString()
        };
        await awardBadge(user.id, uniqueBadge);
        toast({
          title: `Badge Earned! ${quizBadge.icon}`,
          description: quizBadge.name,
        });
      }
      
      // Perfect score badge
      if (percentage === 100) {
        const perfectBadge = badges.find(b => b.id === 'perfect-score');
        if (perfectBadge) {
          await awardBadge(user.id, { ...perfectBadge, earnedAt: new Date().toISOString() });
          toast({
            title: `Badge Earned! ${perfectBadge.icon}`,
            description: perfectBadge.name,
          });
        }
      }
      
      // Refresh data
      await refreshUserProfile();
      await refreshLeaderboard();
      
      toast({
        title: `+${totalPoints} Points! 🎉`,
        description: `Quiz completed with ${percentage.toFixed(0)}% score`,
      });
      
    } catch (error) {
      console.error('Error completing quiz:', error);
    }
  };

  const refreshChallenges = () => {
    const defaultChallenges = getDefaultChallenges().map(c => ({ ...c, completed: false }));
    setChallenges(defaultChallenges);
  };

  return (
    <GameContext.Provider
      value={{
        challenges,
        leaderboard,
        awardPointsToUser,
        completeChallenge,
        completeQuiz,
        refreshChallenges,
        refreshLeaderboard
      }}
    >
      {children}
    </GameContext.Provider>
  );
};

export const useGame = () => {
  const context = useContext(GameContext);
  if (context === undefined) {
    throw new Error('useGame must be used within a GameProvider');
  }
  return context;
};